import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../database";

/** Run a dynamic list of write queries in one round trip (one libsql batch = one transaction). */
export async function runBatch(ops: BatchItem<"sqlite">[]) {
  if (!ops.length) return;
  for (let i = 0; i < ops.length; i += 200) {
    const part = ops.slice(i, i + 200);
    await db.batch(part as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
}
