import { getCoverProfile } from "@/server/backend/profile";
import { withCovers } from "@/server/backend/covers";

export const dynamic = "force-dynamic";

/** The household's cover profile: every holding with its setup step, headline facts and confirmed people. Backend: GET /api/v1/households/{id}/cover-profile. */
export const GET = (req: Request) => withCovers(req, (ctx) => getCoverProfile(ctx));
