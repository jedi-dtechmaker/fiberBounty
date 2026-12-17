import { randomUUID } from "node:crypto";
import { db, transaction } from "./db";
import { assert, AppError } from "./errors";
import { moderatorAuthorized, payerAuthorized } from "./auth";
import * as v from "./validation";
import * as fiber from "./fiber";
import type { User, Task, Report, Dashboard, PaymentStatus } from "./types";
type Row = Record<string, string | number | null>;
type Gateway = Pick<typeof fiber, "parseInvoice" | "sendPayment" | "getPayment">;
const taskSelect = `SELECT t.*, u.name AS owner_name,
  (SELECT COUNT(*) FROM reports r WHERE r.task_id=t.id AND r.status='ACCEPTED') AS accepted_count,
  (SELECT COUNT(*) FROM reports r WHERE r.task_id=t.id) AS report_count
  FROM tasks t JOIN users u ON u.id=t.owner_id`;
const reportSelect = `SELECT r.id,r.task_id,r.author_id,r.title,r.steps,r.expected,r.actual,r.environment,
  r.status,r.feedback,r.created_at,r.reviewed_at,r.payment_status,r.invoice,r.payment_hash,r.payment_error,
  r.paid_at,r.fee_atomic,r.invoice_expires_at,r.payout_address, (r.evidence IS NOT NULL) AS has_evidence,
  t.owner_id,t.title AS task_title,t.product_name,t.reward_atomic,u.name AS author_name,
  a.status AS appeal_status,a.reason AS appeal_reason,a.resolution AS appeal_resolution
  FROM reports r JOIN tasks t ON t.id=r.task_id JOIN users u ON u.id=r.author_id LEFT JOIN report_appeals a ON a.report_id=r.id`;
function taskData(row: Row): Task {
    return {
        id: String(row.id),
        ownerId: String(row.owner_id),
        ownerName: String(row.owner_name),
        title: String(row.title),
        productName: String(row.product_name),
        productUrl: String(row.product_url),
        description: String(row.description),
        instructions: String(row.instructions),
        scope: String(row.scope),
        platform: row.platform as Task["platform"],
        priority: row.priority as Task["priority"],
        reward: fiber.fromAtomic(String(row.reward_atomic)),
        maxAccepted: Number(row.max_accepted),
        acceptedCount: Number(row.accepted_count),
        reportCount: Number(row.report_count),
        reviewDays: Number(row.review_days),
        status: row.status as Task["status"],
        createdAt: String(row.created_at),
    };
}
function reportData(row: Row): Report {
    return {
        id: String(row.id),
        taskId: String(row.task_id),
        taskTitle: String(row.task_title),
        productName: String(row.product_name),
        reward: fiber.fromAtomic(String(row.reward_atomic)),
        authorId: String(row.author_id),
        authorName: String(row.author_name),
        ownerId: String(row.owner_id),
        title: String(row.title),
        steps: String(row.steps),
        expected: String(row.expected),
        actual: String(row.actual),
        environment: String(row.environment),
        evidenceUrl: row.has_evidence ? `/api/evidence/${row.id}` : null,
        status: row.status as Report["status"],
        feedback: row.feedback as string | null,
        createdAt: String(row.created_at),
        reviewedAt: row.reviewed_at as string | null,
        paymentStatus: row.payment_status as PaymentStatus,
        invoice: row.invoice as string | null,
        paymentHash: row.payment_hash as string | null,
        paymentError: row.payment_error as string | null,
        paidAt: row.paid_at as string | null,
        fee: row.fee_atomic === null ? null : fiber.fromAtomic(String(row.fee_atomic)),
        payoutAddress: row.payout_address as string | null,
        appeal: row.appeal_status ? { status: row.appeal_status as "PENDING" | "REJECTION_UPHELD" | "ACCEPTED" | "VALID_NO_SLOT", reason: String(row.appeal_reason), resolution: row.appeal_resolution as string | null } : null,
    };
}
export async function getTask(id: string): Promise<Task> {
    const row = await db().prepare(`${taskSelect} WHERE t.id=?`).get(id) as Row | undefined;
    assert(row, 404, "Task not found.");
    return taskData(row);
}
export async function listTasks(search = "", platform = ""): Promise<Task[]> {
    assert(search.length <= 200, 400, "Search is too long.");
    if (platform)
        v.choice(platform, ["WEB", "MOBILE", "DESKTOP", "API"] as const, "platform");
    const escaped = search.replace(/[\\%_]/g, "\\$&");
    return (await db()
        .prepare(`${taskSelect} WHERE t.status='OPEN' AND (?='' OR t.platform=?) AND (?='' OR t.title LIKE ? ESCAPE '\\' OR t.product_name LIKE ? ESCAPE '\\') ORDER BY t.created_at DESC LIMIT 100`)
        .all(platform, platform, search, `%${escaped}%`, `%${escaped}%`) as Row[]).map(taskData);
}
export async function createTask(user: User, input: unknown): Promise<Task> {
    assert(user.role === "TEAM", 403, "Only teams can publish testing tasks.");
    const body = v.object(input);
    const title = v.text(body.title, "Task title", 5, 140), productName = v.text(body.productName, "Product name", 2, 100);
    const productUrl = v.productUrl(body.productUrl), description = v.text(body.description, "Description", 20, 6000);
    const instructions = v.text(body.instructions, "Testing instructions", 20, 10000), scope = v.text(body.scope, "Testing scope", 10, 5000);
    const platform = v.choice(body.platform, ["WEB", "MOBILE", "DESKTOP", "API"] as const, "platform");
    const priority = v.choice(body.priority ?? "MEDIUM", ["LOW", "MEDIUM", "HIGH"] as const, "priority");
    const rewardText = v.text(body.reward, "Reward", 1, 32);
    let reward: string;
    try {
        reward = fiber.toAtomic(rewardText);
    }
    catch {
        throw new AppError(400, "Reward must be a positive test CKB amount with at most 8 decimals.");
    }
    assert(BigInt(reward) > 0n && BigInt(reward) <= 1000000000000000000n, 400, "Reward must be positive and no larger than 10 billion test CKB.");
    const maxAccepted = v.integer(body.maxAccepted, "Reward slots", 1, 1000), reviewDays = v.integer(body.reviewDays, "Review period", 1, 30);
    const id = randomUUID();
    await db()
        .prepare("INSERT INTO tasks(id,owner_id,title,product_name,product_url,description,instructions,scope,platform,priority,reward_atomic,max_accepted,review_days,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, user.id, title, productName, productUrl, description, instructions, scope, platform, priority, reward, maxAccepted, reviewDays, new Date().toISOString());
    return await getTask(id);
}
export async function updateTask(user: User, id: string, input: unknown): Promise<Task> {
    const task = await getTask(id);
    assert(task.ownerId === user.id, 403, "Only the task owner can change this task.");
    const status = v.choice(v.object(input).status, ["OPEN", "CLOSED"] as const, "task status");
    await db().prepare("UPDATE tasks SET status=? WHERE id=?").run(status, id);
    return await getTask(id);
}
async function reportRow(user: User, id: string): Promise<Row> {
    const row = await db().prepare(`${reportSelect} WHERE r.id=?`).get(id) as Row | undefined;
    assert(row && (row.author_id === user.id || row.owner_id === user.id || (await moderatorAuthorized(user.id) && row.appeal_status && row.author_id !== user.id && row.owner_id !== user.id)), 404, "Report not found.");
    return row;
}
async function notify(userId: string, message: string, href: string): Promise<void> {
    await db().prepare("INSERT INTO notifications(id,user_id,message,href,created_at) VALUES(?,?,?,?,?)")
        .run(randomUUID(), userId, message, href, new Date().toISOString());
}
export async function notifications(user: User) {
    const rows = await db().prepare("SELECT id,message,href,created_at,read_at FROM notifications WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 50").all(user.id) as Row[];
    const count = await db().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL").get(user.id) as Row;
    return {
        notifications: rows.map((row) => ({ id: String(row.id), message: String(row.message), href: String(row.href), createdAt: String(row.created_at), readAt: row.read_at as string | null })),
        unreadCount: Number(count.n),
    };
}
export async function markNotificationsRead(user: User): Promise<void> {
    await db().prepare("UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL").run(new Date().toISOString(), user.id);
}
export async function getReport(user: User, id: string): Promise<Report> {
    return reportData(await reportRow(user, id));
}
export async function submitReport(user: User, taskId: string, input: unknown, evidence?: Uint8Array): Promise<Report> {
    assert(user.role === "TESTER", 403, "Only tester accounts can submit reports.");
    const body = v.object(input), title = v.text(body.title, "Report title", 5, 160), steps = v.text(body.steps, "Steps to reproduce", 15, 12000);
    const expected = v.text(body.expected, "Expected result", 5, 5000), actual = v.text(body.actual, "Actual result", 5, 5000), environment = v.text(body.environment, "Environment", 3, 1000);
    const evidenceType = evidence ? v.imageType(evidence) : null, id = randomUUID();
    await transaction(async () => {
        const task = await getTask(taskId);
        assert(task.ownerId !== user.id, 403, "You cannot submit to your own task.");
        assert(task.status === "OPEN", 409, "This task is closed to new reports.");
        assert(task.acceptedCount < task.maxAccepted, 409, "All reward slots have been filled.");
        const count = await db()
            .prepare("SELECT COUNT(*) AS n FROM reports WHERE task_id=? AND author_id=?")
            .get(taskId, user.id) as unknown as {
            n: number;
        };
        assert(count.n < 20, 429, "You have reached the 20-report limit for this task.");
        await db()
            .prepare("INSERT INTO reports(id,task_id,author_id,title,steps,expected,actual,environment,evidence,evidence_type,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
            .run(id, taskId, user.id, title, steps, expected, actual, environment, evidence ? Buffer.from(evidence) : null, evidenceType, new Date().toISOString());
        await notify(task.ownerId, `${user.name} submitted a report for ${task.title}.`, `/reports/${id}`);
    });
    return await getReport(user, id);
}
export async function reviewReport(user: User, id: string, input: unknown): Promise<Report> {
    const body = v.object(input), decision = v.choice(body.decision, ["ACCEPTED", "REJECTED"] as const, "review decision");
    const feedback = v.text(body.feedback, "Review feedback", 3, 3000);
    await transaction(async () => {
        const report = await reportRow(user, id);
        assert(report.owner_id === user.id, 403, "Only the task owner can review this report.");
        assert(report.status === "SUBMITTED", 409, "This report already has a final review decision.");
        if (decision === "ACCEPTED") {
            const task = await getTask(String(report.task_id));
            assert(task.acceptedCount < task.maxAccepted, 409, "This task has no reward slots left.");
        }
        await db()
            .prepare("UPDATE reports SET status=?,feedback=?,reviewed_at=? WHERE id=?")
            .run(decision, feedback, new Date().toISOString(), id);
        await notify(String(report.author_id), `Your report for ${report.task_title} was ${decision === "ACCEPTED" ? "approved" : "rejected"}.`, `/reports/${id}`);
    });
    return await getReport(user, id);
}
export async function appealReport(user: User, id: string, input: unknown): Promise<Report> {
    const reason = v.text(v.object(input).reason, "Appeal reason", 10, 3000);
    await transaction(async () => {
        const report = await reportRow(user, id);
        assert(report.author_id === user.id && report.status === "REJECTED", 403, "Only the author can appeal a rejected report.");
        assert(!report.appeal_status, 409, "This report has already been appealed.");
        assert(typeof report.reviewed_at === "string" && Date.parse(report.reviewed_at) + 7 * 86400000 > Date.now(), 409, "The seven-day appeal period has ended.");
        await db().prepare("INSERT INTO report_appeals(report_id,reason,status,submitted_at) VALUES(?,?,'PENDING',?)").run(id, reason, new Date().toISOString());
    });
    return await getReport(user, id);
}
export async function pendingAppeals(user: User): Promise<Report[]> {
    assert(await moderatorAuthorized(user.id), 403, "Moderator access required.");
    return (await db().prepare(`${reportSelect} WHERE a.status='PENDING' AND r.author_id<>? AND t.owner_id<>? ORDER BY a.submitted_at ASC`).all(user.id, user.id) as Row[]).map(reportData);
}
export async function resolveAppeal(user: User, id: string, input: unknown): Promise<Report> {
    assert(await moderatorAuthorized(user.id), 403, "Moderator access required.");
    const body = v.object(input);
    const decision = v.choice(body.decision, ["UPHOLD_REJECTION", "VALID"] as const, "appeal decision");
    const resolution = v.text(body.resolution, "Resolution", 10, 3000);
    await transaction(async () => {
        const report = await reportRow(user, id);
        assert(report.author_id !== user.id && report.owner_id !== user.id, 403, "A moderator cannot review their own report or bounty.");
        assert(report.status === "REJECTED" && report.appeal_status === "PENDING", 409, "This appeal is no longer pending.");
        let status: "REJECTION_UPHELD" | "ACCEPTED" | "VALID_NO_SLOT" = "REJECTION_UPHELD";
        if (decision === "VALID") {
            const task = await getTask(String(report.task_id));
            if (task.acceptedCount < task.maxAccepted) {
                await db().prepare("UPDATE reports SET status='ACCEPTED' WHERE id=?").run(id);
                status = "ACCEPTED";
            }
            else
                status = "VALID_NO_SLOT";
        }
        await db().prepare("UPDATE report_appeals SET status=?,resolution=?,moderator_id=?,resolved_at=? WHERE report_id=? AND status='PENDING'").run(status, resolution, user.id, new Date().toISOString(), id);
        const outcome = status === "ACCEPTED" ? "approved" : status === "VALID_NO_SLOT" ? "found valid, but no reward slot remains" : "rejected";
        await notify(String(report.author_id), `Your appeal for ${report.task_title} was ${outcome}.`, `/reports/${id}`);
    });
    return await getReport(user, id);
}
function payoutAddress(value: unknown): string | null | undefined {
    if (value === undefined || value === null || value === "")
        return undefined;
    assert(typeof value === "string" && /^ckt1[023456789acdefghjklmnpqrstuvwxyz]{20,200}$/.test(value), 400, "Provide a valid-looking CKB testnet address to forward your reward.");
    return value;
}
export async function attachInvoice(user: User, id: string, input: unknown, gateway: Gateway = fiber): Promise<Report> {
    const body = v.object(input);
    const invoice = v.text(body.invoice, "Fiber invoice", 10, 16000);
    const forwardTo = payoutAddress(body.payoutAddress);
    const initial = await reportRow(user, id);
    assert(initial.author_id === user.id, 403, "Only the report author can attach a payout invoice.");
    assert(initial.status === "ACCEPTED", 409, "The team must accept this report before you request payment.");
    assert(!["PENDING", "PAID"].includes(String(initial.payment_status)), 409, "This payment has already been sent. Check its status instead.");
    let parsed: Awaited<ReturnType<Gateway["parseInvoice"]>>;
    try {
        parsed = await gateway.parseInvoice(invoice);
    }
    catch {
        throw new AppError(400, "The invoice could not be validated. Use an unexpired native CKB Fiber testnet invoice and check the node connection.");
    }
    assert(parsed.amountAtomic === String(initial.reward_atomic), 400, "Invoice amount must exactly match the task reward.");
    assert(parsed.expiresAt > Date.now() + 15000, 400, "The invoice expires too soon. Create a fresh invoice.");
    await transaction(async () => {
        const report = await reportRow(user, id);
        assert(report.status === "ACCEPTED" &&
            !["PENDING", "PAID"].includes(String(report.payment_status)), 409, "The report is no longer available for a new invoice.");
        const previous = await db()
            .prepare("SELECT report_id,status FROM payment_attempts WHERE payment_hash=?")
            .get(parsed.paymentHash) as unknown as {
            report_id: string;
            status: string;
        } | undefined;
        if (previous) {
            assert(previous.report_id === id &&
                report.payment_hash === parsed.paymentHash &&
                previous.status === "READY", 409, "This invoice has already been assigned or attempted. Create a new invoice.");
        }
        else {
            const now = new Date().toISOString();
            await db()
                .prepare("INSERT INTO payment_attempts(payment_hash,report_id,invoice,status,created_at,updated_at) VALUES(?,?,?,?,?,?)")
                .run(parsed.paymentHash, id, parsed.invoice, "READY", now, now);
        }
        if (forwardTo === undefined) {
            await db()
                .prepare("UPDATE reports SET invoice=?,payment_hash=?,invoice_expires_at=?,payment_status='READY',payment_error=NULL,fee_atomic=NULL WHERE id=?")
                .run(parsed.invoice, parsed.paymentHash, parsed.expiresAt, id);
        }
        else {
            await db()
                .prepare("UPDATE reports SET invoice=?,payment_hash=?,invoice_expires_at=?,payment_status='READY',payment_error=NULL,fee_atomic=NULL,payout_address=? WHERE id=?")
                .run(parsed.invoice, parsed.paymentHash, parsed.expiresAt, forwardTo, id);
        }
    });
    return await getReport(user, id);
}
type InvoiceCreator = (amount: string, description: string) => Promise<{ invoice: string }>;
/** Fallback when a tester cannot run a Fiber wallet: create the invoice on the operator's receiving node. */
export async function generateOperatorInvoice(user: User, id: string, input: unknown = {}, gateway: Gateway = fiber, createInvoice: InvoiceCreator = fiber.createReceivingInvoice): Promise<Report> {
    const body = v.object(input);
    const forwardTo = payoutAddress(body.payoutAddress);
    const initial = await reportRow(user, id);
    assert(initial.author_id === user.id, 403, "Only the report author can request a payout invoice.");
    assert(initial.status === "ACCEPTED", 409, "The team must accept this report before you request payment.");
    assert(!["PENDING", "PAID"].includes(String(initial.payment_status)), 409, "This payment has already been sent. Check its status instead.");
    let invoice: string;
    try {
        const created = await createInvoice(fiber.fromAtomic(String(initial.reward_atomic)), "FiberBounty accepted report reward");
        invoice = created.invoice;
    }
    catch {
        throw new AppError(503, "The app's testnet receiving node is not configured or unavailable. Paste your own Fiber invoice or try again later.");
    }
    return await attachInvoice(user, id, { invoice, ...(forwardTo === undefined ? {} : { payoutAddress: forwardTo }) }, gateway);
}
async function savePaymentResult(id: string, hash: string, result: Awaited<ReturnType<Gateway["getPayment"]>>) {
    assert(result.paymentHash === hash, 502, "The Fiber node returned a different payment hash.");
    await transaction(async () => {
        const attempt = await db()
            .prepare("SELECT send_started_at FROM payment_attempts WHERE payment_hash=?")
            .get(hash) as unknown as {
            send_started_at: number | null;
        } | undefined;
        assert(attempt?.send_started_at, 502, "Payment submission has not been confirmed.");
        const current = await db()
            .prepare("SELECT payment_hash,payment_status FROM reports WHERE id=?")
            .get(id) as unknown as {
            payment_hash: string;
            payment_status: string;
        };
        if (current.payment_hash !== hash || current.payment_status === "PAID")
            return;
        // Definitive failed payments stay terminal; replacing them requires a fresh invoice.
        if (current.payment_status === "FAILED")
            return;
        const now = new Date().toISOString(), status = result.status;
        const error = status === "FAILED"
            ? "Fiber could not complete this payment. Check channel liquidity and attach a fresh invoice."
            : null;
        await db()
            .prepare("UPDATE reports SET payment_status=?,payment_error=?,fee_atomic=?,paid_at=? WHERE id=?")
            .run(status, error, result.feeAtomic, status === "PAID" ? now : null, id);
        await db()
            .prepare("UPDATE payment_attempts SET status=?,updated_at=? WHERE payment_hash=?")
            .run(status, now, hash);
    });
}
async function markUncertain(id: string, hash: string) {
    await db()
        .prepare("UPDATE reports SET payment_error=? WHERE id=? AND payment_hash=? AND payment_status='PENDING'")
        .run("Payment confirmation is unavailable. Check payment status before taking any further action.", id, hash);
}
export async function payReport(user: User, id: string, gateway: Gateway = fiber): Promise<Report> {
    const initial = await reportRow(user, id);
    assert(initial.owner_id === user.id, 403, "Only the task owner can pay this reward.");
    assert(await payerAuthorized(user.id), 403, "This team is not authorized to use the configured payer node. Ask the application operator to authorize it.");
    if (initial.payment_status === "PENDING" || initial.payment_status === "PAID")
        return reportData(initial);
    const payment = await transaction(async () => {
        const row = await reportRow(user, id);
        assert(await payerAuthorized(user.id), 403, "Payer authorization has changed.");
        assert(row.status === "ACCEPTED" && row.payment_status === "READY", 409, "An accepted report needs a valid payout invoice before payment.");
        assert(Number(row.invoice_expires_at) > Date.now() + 5000, 409, "This invoice has expired. Ask the tester for a fresh one.");
        const now = new Date().toISOString();
        await db()
            .prepare("UPDATE reports SET payment_status='PENDING',payment_error=NULL WHERE id=?")
            .run(id);
        await db()
            .prepare("UPDATE payment_attempts SET status='PENDING',updated_at=? WHERE payment_hash=?")
            .run(now, String(row.payment_hash));
        return {
            invoice: String(row.invoice),
            hash: String(row.payment_hash),
            amount: String(row.reward_atomic),
        };
    });
    try {
        const beforeSubmit = async () => {
            await transaction(async () => {
                const current = await db()
                    .prepare("SELECT payment_status,payment_hash FROM reports WHERE id=?")
                    .get(id) as unknown as {
                    payment_status: string;
                    payment_hash: string;
                };
                assert(current.payment_status === "PENDING" &&
                    current.payment_hash === payment.hash, 409, "Payment reservation changed before submission.");
                assert(await payerAuthorized(user.id), 403, "Payer authorization changed before submission.");
                await db()
                    .prepare("UPDATE payment_attempts SET send_started_at=? WHERE payment_hash=?")
                    .run(Date.now(), payment.hash);
            });
        };
        await savePaymentResult(id, payment.hash, await gateway.sendPayment(payment.invoice, payment.hash, payment.amount, beforeSubmit));
    }
    catch (error) {
        const attempt = await db()
            .prepare("SELECT send_started_at FROM payment_attempts WHERE payment_hash=?")
            .get(payment.hash) as unknown as {
            send_started_at: number | null;
        };
        if (error instanceof fiber.FiberError &&
            error.safeBeforeSubmission &&
            !attempt.send_started_at) {
            await transaction(async () => {
                await db()
                    .prepare("UPDATE reports SET payment_status='READY',payment_error=? WHERE id=? AND payment_hash=? AND payment_status='PENDING'")
                    .run("Payment was not submitted. Check the node connection and use a fresh invoice if needed, then try again.", id, payment.hash);
                await db()
                    .prepare("UPDATE payment_attempts SET status='READY',updated_at=? WHERE payment_hash=?")
                    .run(new Date().toISOString(), payment.hash);
            });
        }
        else {
            await markUncertain(id, payment.hash);
        }
    }
    return await getReport(user, id);
}
export async function reconcilePayment(user: User, id: string, gateway: Gateway = fiber): Promise<Report> {
    const row = await reportRow(user, id);
    if (row.payment_status !== "PENDING")
        return reportData(row);
    const hash = String(row.payment_hash);
    const attempt = await db()
        .prepare("SELECT send_started_at FROM payment_attempts WHERE payment_hash=?")
        .get(hash) as unknown as {
        send_started_at: number | null;
    } | undefined;
    if (!attempt?.send_started_at)
        return reportData(row);
    try {
        await savePaymentResult(id, hash, await gateway.getPayment(hash));
    }
    catch {
        await markUncertain(id, hash);
    }
    return await getReport(user, id);
}
export async function dashboard(user: User): Promise<Dashboard> {
    const tasks = (await db()
        .prepare(`${taskSelect} WHERE t.owner_id=? ORDER BY t.created_at DESC LIMIT 200`)
        .all(user.id) as Row[]).map(taskData);
    const reports = (await db()
        .prepare(`${reportSelect} WHERE ${user.role === "TEAM" ? "t.owner_id" : "r.author_id"}=? ORDER BY r.created_at DESC LIMIT 500`)
        .all(user.id) as Row[]).map(reportData);
    // Aggregate all activity, not just the bounded dashboard rows.
    const all = await db()
        .prepare(`SELECT r.status,r.payment_status,t.reward_atomic FROM reports r JOIN tasks t ON t.id=r.task_id WHERE ${user.role === "TEAM" ? "t.owner_id" : "r.author_id"}=?`)
        .all(user.id) as Row[];
    const openTasks = user.role === "TEAM"
        ? Number((await db()
            .prepare("SELECT COUNT(*) AS n FROM tasks WHERE owner_id=? AND status='OPEN'")
            .get(user.id) as unknown as {
            n: number;
        }).n)
        : Number((await db()
            .prepare("SELECT COUNT(*) AS n FROM tasks WHERE status='OPEN'")
            .get() as unknown as {
            n: number;
        }).n);
    return {
        tasks,
        reports,
        stats: {
            openTasks,
            submitted: all.filter((r) => r.status === "SUBMITTED").length,
            accepted: all.filter((r) => r.status === "ACCEPTED").length,
            paid: all.filter((r) => r.payment_status === "PAID").length,
            totalPaid: fiber.fromAtomic(all
                .filter((r) => r.payment_status === "PAID")
                .reduce((sum, r) => sum + BigInt(String(r.reward_atomic)), 0n)
                .toString()),
        },
    };
}
export async function getEvidence(user: User, id: string): Promise<{
    bytes: Uint8Array;
    type: string;
}> {
    await reportRow(user, id);
    const row = await db()
        .prepare("SELECT evidence,evidence_type FROM reports WHERE id=?")
        .get(id) as unknown as {
        evidence: Uint8Array | ArrayBuffer | null;
        evidence_type: string | null;
    };
    assert(row.evidence && row.evidence_type, 404, "Screenshot not found.");
    return { bytes: row.evidence instanceof Uint8Array ? row.evidence : new Uint8Array(row.evidence), type: row.evidence_type };
}
