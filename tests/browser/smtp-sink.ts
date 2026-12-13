import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:tls";

const keyPath = process.env.E2E_SMTP_KEY;
const certPath = process.env.E2E_SMTP_CERT;
const mailbox = process.env.E2E_MAILBOX_DIR;
const port = Number(process.env.E2E_SMTP_PORT || "2465");
if (!keyPath || !certPath || !mailbox) throw new Error("Set E2E_SMTP_KEY, E2E_SMTP_CERT and E2E_MAILBOX_DIR.");
mkdirSync(mailbox, { recursive: true, mode: 0o700 });

const server = createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (socket) => {
  let buffer = "";
  let recipient = "";
  let collecting = false;
  let message = "";
  socket.setEncoding("utf8");
  socket.write("220 localhost ESMTP test sink\r\n");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    let index: number;
    while ((index = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (collecting) {
        if (line === ".") {
          const name = createHash("sha256").update(recipient).digest("hex");
          writeFileSync(join(mailbox, `${name}.eml`), message, { mode: 0o600 });
          collecting = false;
          socket.write("250 Message accepted\r\n");
        } else message += `${line}\r\n`;
      } else if (/^EHLO /i.test(line)) socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
      else if (/^AUTH PLAIN /i.test(line)) socket.write("235 Authentication successful\r\n");
      else if (/^MAIL FROM:/i.test(line)) socket.write("250 Sender accepted\r\n");
      else if (/^RCPT TO:/i.test(line)) {
        recipient = line.match(/<([^>]+)>/)?.[1].toLowerCase() || "";
        socket.write(recipient ? "250 Recipient accepted\r\n" : "550 Invalid recipient\r\n");
      } else if (line === "DATA") {
        collecting = true;
        message = "";
        socket.write("354 End with dot\r\n");
      } else if (line === "QUIT") socket.end("221 Bye\r\n");
      else socket.write("250 OK\r\n");
    }
  });
});
server.listen(port, "127.0.0.1", () => console.log(`Local test SMTP sink listening on ${port}`));
