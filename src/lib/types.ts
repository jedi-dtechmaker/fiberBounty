export type Role = "TEAM" | "TESTER";
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  payerAuthorized: boolean;
  moderatorAuthorized: boolean;
}
export type Platform = "WEB" | "MOBILE" | "DESKTOP" | "API";
export type BountyPriority = "LOW" | "MEDIUM" | "HIGH";
export interface Task {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  productName: string;
  productUrl: string;
  description: string;
  instructions: string;
  scope: string;
  platform: Platform;
  priority: BountyPriority;
  reward: string;
  maxAccepted: number;
  acceptedCount: number;
  reportCount: number;
  reviewDays: number;
  status: "OPEN" | "CLOSED";
  createdAt: string;
}
export type PaymentStatus = "NONE" | "READY" | "PENDING" | "PAID" | "FAILED";
export interface Report {
  id: string;
  taskId: string;
  taskTitle: string;
  productName: string;
  reward: string;
  authorId: string;
  authorName: string;
  ownerId: string;
  title: string;
  steps: string;
  expected: string;
  actual: string;
  environment: string;
  evidenceUrl: string | null;
  status: "SUBMITTED" | "ACCEPTED" | "REJECTED";
  feedback: string | null;
  createdAt: string;
  reviewedAt: string | null;
  paymentStatus: PaymentStatus;
  invoice: string | null;
  paymentHash: string | null;
  paymentError: string | null;
  paidAt: string | null;
  fee: string | null;
  payoutAddress: string | null;
  appeal: { status: "PENDING" | "REJECTION_UPHELD" | "ACCEPTED" | "VALID_NO_SLOT"; reason: string; resolution: string | null } | null;
}
export interface Dashboard {
  tasks: Task[];
  reports: Report[];
  stats: {
    openTasks: number;
    submitted: number;
    accepted: number;
    paid: number;
    totalPaid: string;
  };
}
export interface FiberStatus {
  configured: boolean;
  connected: boolean;
  payerAuthorized: boolean;
  nodeId?: string;
  error?: string;
}
