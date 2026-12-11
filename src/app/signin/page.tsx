import { redirect } from "next/navigation";

export const metadata = { title: "Sign in" };

// /signin is kept as a route only so Google errors, return paths and waitlist links that still point here keep working.
// Every query key is carried over to the front door at /.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries((await searchParams) ?? {})) {
    for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, one);
  }
  const search = query.toString();
  redirect(search ? `/?${search}` : "/");
}
