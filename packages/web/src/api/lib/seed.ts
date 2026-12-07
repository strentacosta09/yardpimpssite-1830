import { eq } from "drizzle-orm";
import { db } from "../database";
import { courseNines, courses, holes, settings } from "../database/schema";
import { COURSES } from "./courses";
import { hashSecret } from "./crypto";

/** Insert the three league courses (idempotent: skips existing names). */
export async function seedCourses() {
  for (const c of COURSES) {
    const existing = await db.select().from(courses).where(eq(courses.name, c.name)).get();
    if (existing) continue;
    const [row] = await db
      .insert(courses)
      .values({ name: c.name, tees: c.tees, notes: c.notes ?? null })
      .returning();
    let order = 0;
    for (const n of c.nines) {
      const [nine] = await db
        .insert(courseNines)
        .values({
          courseId: row.id,
          name: n.name,
          sortOrder: order++,
          par: n.pars.reduce((a, b) => a + b, 0),
          rating: n.rating,
          slope: n.slope,
        })
        .returning();
      await db.insert(holes).values(n.pars.map((par, i) => ({ nineId: nine.id, number: i + 1, par, hcp: n.hcps[i] })));
    }
  }
}

export async function setSetting(key: string, value: string) {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function getSetting(key: string) {
  const r = await db.select().from(settings).where(eq(settings.key, key)).get();
  return r?.value ?? null;
}

export async function setAdminPassword(password: string) {
  await setSetting("adminPasswordHash", hashSecret(password));
}
