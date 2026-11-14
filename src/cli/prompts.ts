/**
 * Interactive prompts. Secret answers are never echoed; this applies to
 * credentials per docs/5.Setup.md section 4.3.
 */
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

export class Prompter {
  private rl = readline.createInterface({ input: stdin, output: stdout });

  close(): void {
    this.rl.close();
  }

  async ask(question: string, defaultValue?: string): Promise<string> {
    const suffix = defaultValue !== undefined ? ` [${defaultValue}]` : "";
    const answer = (await this.rl.question(`${question}${suffix}: `)).trim();
    return answer || defaultValue || "";
  }

  async confirm(question: string, defaultYes = false): Promise<boolean> {
    const hint = defaultYes ? "Y/n" : "y/N";
    const answer = (await this.rl.question(`${question} (${hint}): `)).trim().toLowerCase();
    return answer === "y" || answer === "yes" || (!answer && defaultYes);
  }

  /** Muted terminal echo while the secret is typed. */
  async secret(question: string): Promise<string> {
    const originalWrite = stdout.write.bind(stdout);
    originalWrite(`${question}: `);
    try {
      // Swallow readline's terminal echo so the answer stays hidden.
      (stdout as { write: typeof stdout.write }).write = (() => true) as typeof stdout.write;
      const answer = await this.rl.question("");
      return answer.trim();
    } finally {
      (stdout as unknown as { write: typeof stdout.write }).write = originalWrite;
      originalWrite("\n");
    }
  }
}
