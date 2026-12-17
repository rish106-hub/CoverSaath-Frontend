// InsurerTile: an insurer's approved logo file, or the insurer's name in a tile when none is approved. Client-safe: the file map comes
// from the server (insurer-files.ts), so this never touches the filesystem. The slug is backend data, so it is checked against a strict
// shape before it can become part of an image path.
import styles from "./logos.module.css";

const SAFE_SLUG = /^[a-z0-9-]{1,60}$/;

export function InsurerTile({ slug, name, files, size = 32 }: { slug?: string | null; name: string; files: Record<string, string>; size?: number }) {
  const file = slug && SAFE_SLUG.test(slug) && Object.hasOwn(files, slug) ? files[slug] : undefined;
  if (file) {
    return (
      <span className={styles.tile} style={{ height: size, minWidth: size, maxWidth: Math.round(size * 2.4) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.img} src={`/logos/${file}`} alt={name} />
      </span>
    );
  }
  return <span className={styles.name} style={{ minHeight: size }}>{name}</span>;
}
