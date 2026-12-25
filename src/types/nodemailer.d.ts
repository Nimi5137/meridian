declare module 'nodemailer' {
  interface TransportOptions {
    host: string;
    port: number;
    secure: boolean;
    requireTLS?: boolean;
    auth?: { user: string; pass: string };
    connectionTimeout?: number;
    greetingTimeout?: number;
    socketTimeout?: number;
    tls?: { minVersion?: string };
  }
  interface MailOptions {
    from: string;
    to: string;
    subject: string;
    text: string;
    messageId?: string;
  }
  interface SentMessageInfo { messageId?: string }
  interface Transporter {
    sendMail(options: MailOptions): Promise<SentMessageInfo>;
    close(): void;
  }
  export function createTransport(options: TransportOptions): Transporter;
}
