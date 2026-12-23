import net from "node:net";

/**
 * A mail server for tests, inside the test's own process: an IMAP mailbox to read from and an SMTP
 * server to send to, both on 127.0.0.1 with made-up messages. The IMAP side knows Gmail's search
 * words ColdDoor uses (in:sent, to:, from: with one address or a list, after:, rfc822msgid:), its
 * conversations and labels, UID ranges, OR, and the plain ones other mailboxes have. The SMTP side can refuse, or drop the line after it has the message, which is
 * the case nobody can tell apart from "it never arrived".
 */

export interface Mail {
  uid: number;
  at: string;
  raw: string;
  sent: boolean;
  /** Gmail's number for the conversation */
  thread: string;
}

export interface NewMail {
  from: string;
  to: string;
  subject?: string;
  text?: string;
  at?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string;
  sent?: boolean;
  headers?: Record<string, string>;
  /** the conversation; otherwise the one of the message it answers, or a new one */
  thread?: string;
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const imapDate = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getUTCDate())}-${months[d.getUTCMonth()]}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`;
};

const headerOf = (raw: string, name: string): string => {
  const head = raw.split("\r\n\r\n")[0].replace(/\r\n[ \t]+/g, " ");
  return new RegExp(`^${name}:\\s*(.*)$`, "im").exec(head)?.[1]?.trim() ?? "";
};
const addressOf = (s: string) => /<([^<>]+)>\s*$/.exec(s)?.[1] ?? s.trim(); // the last one: a name can have <> in it too
const str = (s: string) => (s ? `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : "NIL");
const addressList = (s: string) => {
  if (!s) return "NIL";
  const parts = s.split(",").map((one) => {
    const [local, domain] = addressOf(one).split("@");
    const named = /^\s*(?:"((?:[^"\\]|\\.)*)"|([^"<]*?))\s*<[^<>]+>\s*$/.exec(one);
    const name = named?.[1] ?? named?.[2] ?? "";
    return `(${str(name)} NIL ${str(local)} ${str(domain ?? "")})`;
  });
  return `(${parts.join("")})`;
};

export class MailboxStandIn {
  mails: Mail[] = [];
  uidValidity = 1;
  /** every search it was asked */
  searches: string[] = [];
  logins: string[] = [];
  refuseLogin = false;
  /** every search finds something: what a broken search looks like */
  findsEverything = false;
  port = 0;
  private uid = 0;
  private server: net.Server | null = null;
  private open = new Set<net.Socket>();

  constructor(readonly gmail = true) {}

  add(m: NewMail): Mail {
    const at = m.at ?? new Date().toISOString();
    const head = [
      `From: ${m.from}`,
      `To: ${m.to}`,
      `Subject: ${m.subject ?? "Hello"}`,
      `Date: ${new Date(at).toUTCString()}`,
      `Message-ID: ${m.messageId ?? `<m${++this.uid}.${Date.now()}@example.test>`}`,
      ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
      ...(m.references ? [`References: ${m.references}`] : []),
      ...Object.entries(m.headers ?? {}).map(([k, v]) => `${k}: ${v}`),
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 7bit",
    ];
    return this.addRaw(`${head.join("\r\n")}\r\n\r\n${(m.text ?? "Hello there.").replace(/\r?\n/g, "\r\n")}`, { at, sent: m.sent, thread: m.thread });
  }

  addRaw(raw: string, { at = new Date().toISOString(), sent = false, thread }: { at?: string; sent?: boolean; thread?: string } = {}): Mail {
    const refs: string[] = `${headerOf(raw, "In-Reply-To")} ${headerOf(raw, "References")}`.match(/<[^<>\s]+>/g) ?? [];
    const answers = this.mails.find((x) => refs.includes(headerOf(x.raw, "Message-ID")));
    const uid = Math.max(0, ...this.mails.map((x) => x.uid), this.lastUid) + 1;
    const mail = { uid, at, raw, sent, thread: thread ?? answers?.thread ?? String(1_700_000_000_000_000_000n + BigInt(uid)) };
    this.lastUid = mail.uid;
    this.mails.push(mail);
    return mail;
  }
  private lastUid = 0;

  async start(port = 0): Promise<number> {
    this.server = net.createServer((sock) => this.serve(sock));
    await new Promise<void>((done) => this.server!.listen(port, "127.0.0.1", done));
    this.port = (this.server.address() as net.AddressInfo).port;
    return this.port;
  }

  async stop(): Promise<void> {
    for (const s of this.open) s.destroy();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  private find(query: string): Mail[] {
    this.searches.push(query);
    if (this.findsEverything) return this.mails;
    // one word goes over the wire without quotes, several with them
    const said = /X-GM-RAW\s+(?:"((?:[^"\\]|\\.)*)"|([^\s"]+))/i.exec(query);
    const raw = said?.[1]?.replace(/\\(.)/g, "$1") ?? said?.[2];
    // conversations: one, or several with OR between them
    const threads = [...query.matchAll(/X-GM-THRID\s+"?(\d+)"?/gi)].map((m) => m[1]);
    const range = /\bUID\s+(\d+):(\d+|\*)/i.exec(query);
    const top = Math.max(0, ...this.mails.map((m) => m.uid));
    // "n:*" always holds the newest message, even when n is past it (RFC 3501)
    const inRange = (m: Mail) => !range || (m.uid >= Number(range[1]) && (range[2] === "*" || m.uid <= Number(range[2]))) || (range[2] === "*" && m.uid === top);
    if (raw !== undefined) {
      const word = (re: RegExp) => re.exec(raw)?.[1]?.toLowerCase();
      const id = word(/rfc822msgid:(\S+)/i);
      const to = word(/\bto:(\S+)/i);
      const some = word(/\bfrom:\(([^)]*)\)/i)?.split(/\s+or\s+/) ?? (word(/\bfrom:([^\s(]+)/i) ? [word(/\bfrom:([^\s(]+)/i)!] : []);
      const day = /\bafter:(\d{4})\/(\d{1,2})\/(\d{1,2})\b/i.exec(raw);
      const after = day ? Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : Number(word(/\bafter:(\d+)/i) ?? 0) * 1000;
      return this.mails.filter(
        (m) =>
          inRange(m) &&
          (!/\bin:sent\b/i.test(raw) || m.sent) &&
          (!id || headerOf(m.raw, "Message-ID").toLowerCase() === `<${id}>`) &&
          (!to || headerOf(m.raw, "To").toLowerCase().includes(to)) &&
          (!some.length || some.some((x) => headerOf(m.raw, "From").toLowerCase().includes(x.trim()))) &&
          (!after || Date.parse(m.at) >= after),
      );
    }
    const since = /\bSINCE\s+"?(\d{1,2}-[A-Za-z]{3}-\d{4})"?/i.exec(query);
    const from = /\bFROM\s+"?([^"\s)]+)"?/i.exec(query)?.[1]?.toLowerCase();
    return this.mails.filter(
      (m) =>
        inRange(m) &&
        (!threads.length || threads.includes(m.thread)) &&
        (!since || Date.parse(m.at) >= Date.parse(`${since[1]} 00:00:00 +0000`)) &&
        (!from || headerOf(m.raw, "From").toLowerCase().includes(from)),
    );
  }

  private part(m: Mail, spec: string): string {
    const [head, ...rest] = m.raw.split("\r\n\r\n");
    const body = rest.join("\r\n\r\n");
    if (spec === "") return m.raw;
    if (/^HEADER\.FIELDS/i.test(spec)) {
      const want = (/\(([^)]*)\)/.exec(spec)?.[1] ?? "").toLowerCase().split(/\s+/);
      const lines = head.replace(/\r\n[ \t]+/g, " ").split("\r\n").filter((l) => want.includes(l.split(":")[0].toLowerCase()));
      return `${lines.join("\r\n")}\r\n\r\n`;
    }
    if (/^HEADER$/i.test(spec)) return `${head}\r\n\r\n`;
    if (/MIME$/i.test(spec)) return `Content-Type: ${headerOf(m.raw, "Content-Type")}\r\nContent-Transfer-Encoding: ${headerOf(m.raw, "Content-Transfer-Encoding") || "7bit"}\r\n\r\n`;
    return body;
  }

  private fetched(m: Mail, seq: number, items: string): Buffer {
    const out: Buffer[] = [Buffer.from(`* ${seq} FETCH (UID ${m.uid}`)];
    const say = (s: string) => out.push(Buffer.from(s));
    if (/\bFLAGS\b/i.test(items)) say(" FLAGS ()");
    if (/\bX-GM-THRID\b/i.test(items)) say(` X-GM-THRID ${m.thread}`);
    if (/\bX-GM-LABELS\b/i.test(items)) say(` X-GM-LABELS (${m.sent ? '"\\\\Sent"' : '"\\\\Inbox"'})`);
    if (/\bINTERNALDATE\b/i.test(items)) say(` INTERNALDATE "${imapDate(m.at)}"`);
    if (/\bENVELOPE\b/i.test(items)) {
      const from = addressList(headerOf(m.raw, "From"));
      say(
        ` ENVELOPE (${str(headerOf(m.raw, "Date"))} ${str(headerOf(m.raw, "Subject"))} ${from} ${from} ${addressList(headerOf(m.raw, "Reply-To")) === "NIL" ? from : addressList(headerOf(m.raw, "Reply-To"))} ${addressList(headerOf(m.raw, "To"))} NIL NIL ${str(headerOf(m.raw, "In-Reply-To"))} ${str(headerOf(m.raw, "Message-ID"))})`,
      );
    }
    if (/\bBODYSTRUCTURE\b/i.test(items)) {
      const type = headerOf(m.raw, "Content-Type");
      const sub = /^text\/(\w+)/i.exec(type)?.[1] ?? "plain";
      const body = Buffer.byteLength(this.part(m, "1"));
      say(` BODYSTRUCTURE ("TEXT" "${sub.toUpperCase()}" ("CHARSET" "utf-8") NIL NIL ${str((headerOf(m.raw, "Content-Transfer-Encoding") || "7bit").toUpperCase())} ${body} ${this.part(m, "1").split("\r\n").length} NIL NIL NIL NIL)`);
    }
    for (const b of items.matchAll(/BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/gi)) {
      const whole = Buffer.from(this.part(m, b[1]));
      const cut = b[2] === undefined ? whole : whole.subarray(Number(b[2]), Number(b[2]) + Number(b[3]));
      say(` BODY[${b[1]}]${b[2] === undefined ? "" : `<${b[2]}>`} {${cut.length}}\r\n`);
      out.push(cut);
    }
    say(")\r\n");
    return Buffer.concat(out);
  }

  private serve(sock: net.Socket): void {
    this.open.add(sock);
    sock.on("close", () => this.open.delete(sock));
    sock.on("error", () => undefined);
    const caps = `IMAP4rev1 ID${this.gmail ? " X-GM-EXT-1" : ""}`;
    const send = (s: string) => sock.write(`${s}\r\n`);
    send(`* OK [CAPABILITY ${caps}] ready`);
    let buf = Buffer.alloc(0);
    let parts: string[] = [];
    let need = 0;
    const handle = (line: string) => {
      const m = /^(\S+)\s+(UID\s+)?(\S+)\s*([\s\S]*)$/i.exec(line);
      if (!m) return;
      const [, tag, uid, name, rest] = m;
      const cmd = name.toUpperCase();
      if (cmd === "CAPABILITY") send(`* CAPABILITY ${caps}`);
      else if (cmd === "ID") send("* ID NIL");
      else if (cmd === "LOGIN") {
        this.logins.push(rest.split(/\s+/)[0].replace(/"/g, ""));
        if (this.refuseLogin) return void send(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)`);
        return void send(`${tag} OK [CAPABILITY ${caps}] signed in`);
      } else if (cmd === "LIST" || cmd === "LSUB") {
        send(`* ${cmd} (\\HasNoChildren) "/" "INBOX"`);
        if (this.gmail) send(`* ${cmd} (\\HasNoChildren \\All) "/" "[Gmail]/All Mail"`);
        send(`* ${cmd} (\\HasNoChildren \\Sent) "/" "${this.gmail ? "[Gmail]/Sent Mail" : "Sent"}"`);
      } else if (cmd === "SELECT" || cmd === "EXAMINE") {
        send("* FLAGS (\\Answered \\Flagged \\Draft \\Deleted \\Seen)");
        send(`* OK [UIDVALIDITY ${this.uidValidity}] UIDs valid`);
        send(`* ${this.mails.length} EXISTS`);
        send("* 0 RECENT");
        send(`* OK [UIDNEXT ${Math.max(0, ...this.mails.map((x) => x.uid)) + 1}] next`);
        return void send(`${tag} OK [READ-ONLY] done`);
      } else if (cmd === "SEARCH") send(`* SEARCH${this.find(rest).map((x) => ` ${x.uid}`).join("")}`);
      else if (cmd === "FETCH") {
        const [, set, items] = /^(\S+)\s+([\s\S]*)$/.exec(rest) ?? [];
        const wanted = new Set<number>();
        const top = Math.max(0, ...this.mails.map((x) => (uid ? x.uid : this.mails.indexOf(x) + 1)));
        for (const piece of (set ?? "").split(",")) {
          const [a, b] = piece.split(":").map((x) => (x === "*" ? top : Number(x)));
          for (let i = Math.min(a, b ?? a); i <= Math.max(a, b ?? a); i++) wanted.add(i);
        }
        this.mails.forEach((x, i) => {
          if (wanted.has(uid ? x.uid : i + 1)) sock.write(this.fetched(x, i + 1, items ?? ""));
        });
      } else if (cmd === "LOGOUT") {
        send("* BYE signing out");
        send(`${tag} OK done`);
        return void sock.end();
      }
      send(`${tag} OK done`);
    };
    sock.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (need) {
          if (buf.length < need) return;
          parts.push(`"${buf.subarray(0, need).toString("utf8").replace(/["\\]/g, "\\$&")}"`);
          buf = buf.subarray(need);
          need = 0;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.subarray(0, nl).toString("utf8");
        buf = buf.subarray(nl + 2);
        const lit = /\{(\d+)(\+?)\}$/.exec(line);
        parts.push(lit ? line.slice(0, lit.index) : line);
        if (lit) {
          need = Number(lit[1]);
          if (!lit[2]) send("+ go ahead");
          continue;
        }
        const whole = parts.join("");
        parts = [];
        handle(whole);
      }
    });
  }
}

/** What the SMTP side does with a message once it has all of it. */
export type SmtpMode = "ok" | "refuse" | "limit" | "drop-kept" | "drop-lost" | "silent";

export class SmtpStandIn {
  mode: SmtpMode = "ok";
  got: { to: string; raw: string; kept: boolean }[] = [];
  port = 0;
  private server: net.Server | null = null;
  private open = new Set<net.Socket>();

  /** `sent`: where it keeps a copy, like Gmail does in Sent mail */
  constructor(readonly sent?: MailboxStandIn) {}

  async start(port = 0): Promise<number> {
    this.server = net.createServer((sock) => {
      this.open.add(sock);
      sock.on("close", () => this.open.delete(sock));
      sock.on("error", () => undefined);
      let to = "";
      let data = false;
      let raw: string[] = [];
      let buf = "";
      sock.write("220 test ESMTP\r\n");
      sock.on("data", (chunk) => {
        buf += chunk.toString();
        for (let i; (i = buf.indexOf("\r\n")) >= 0; ) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (data) {
            if (line !== ".") {
              raw.push(line.replace(/^\.\./, "."));
              continue;
            }
            data = false;
            const kept = this.mode === "ok" || this.mode === "drop-kept";
            this.got.push({ to, raw: raw.join("\r\n"), kept });
            if (kept) this.sent?.addRaw(raw.join("\r\n"), { sent: true });
            raw = [];
            if (this.mode === "limit") sock.write("550-5.4.5 Daily user sending limit exceeded.\r\n550 5.4.5 For more information, see the help page\r\n");
            else if (this.mode === "refuse") sock.write("554 5.7.1 Message refused\r\n");
            else if (this.mode === "silent") continue;
            else if (this.mode === "ok") sock.write("250 2.0.0 OK queued\r\n");
            else sock.destroy();
            continue;
          }
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === "EHLO") sock.write("250-test\r\n250 AUTH PLAIN LOGIN\r\n");
          else if (cmd === "AUTH") sock.write("235 ok\r\n");
          else if (cmd === "RCPT") {
            to = /<([^>]*)>/.exec(line)?.[1] ?? "";
            sock.write("250 OK\r\n");
          } else if (cmd === "DATA") {
            data = true;
            sock.write("354 go\r\n");
          } else if (cmd === "QUIT") {
            sock.write("221 bye\r\n");
            sock.end();
          } else sock.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((done) => this.server!.listen(port, "127.0.0.1", done));
    this.port = (this.server.address() as net.AddressInfo).port;
    return this.port;
  }

  async stop(): Promise<void> {
    for (const s of this.open) s.destroy();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }
}
