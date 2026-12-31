/**
 * File storage. Everything goes through these four functions.
 *
 * Where a Vercel Blob store is connected (BLOB_READ_WRITE_TOKEN is set, as on Vercel) files
 * live there, privately: the browser only ever reaches them through /api/files, which checks
 * ownership. Without the token, files go to the local disk, which suits development.
 */
import { mkdir, readFile, rm, writeFile, cp } from "node:fs/promises";
import path from "node:path";
import { copy, del, get, list, put } from "@vercel/blob";

const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

const ROOT = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.STORAGE_DIR ?? "./storage");

function resolveKey(key: string): string {
  const full = path.resolve(ROOT, key);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error("Invalid file path.");
  return full;
}

/** Rejects keys that could address anything outside the intended folder. */
function blobKey(key: string): string {
  if (!key || key.startsWith("/") || key.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error("Invalid file path.");
  return key;
}

async function listAll(folder: string): Promise<{ url: string; pathname: string }[]> {
  const prefix = `${blobKey(folder)}/`;
  const found: { url: string; pathname: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor });
    found.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return found;
}

export async function putFile(key: string, bytes: Uint8Array): Promise<string> {
  if (blobEnabled()) {
    await put(blobKey(key), Buffer.from(bytes), { access: "private", addRandomSuffix: false, allowOverwrite: true });
    return fileUrl(key);
  }
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return fileUrl(key);
}

export async function getFile(key: string): Promise<Buffer | null> {
  if (blobEnabled()) {
    // Skip the CDN cache so a re-uploaded image is never served stale.
    const result = await get(blobKey(key), { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return null;
    return Buffer.from(await new Response(result.stream).arrayBuffer());
  }
  try {
    return await readFile(resolveKey(key));
  } catch {
    return null;
  }
}

export async function deleteFolder(key: string): Promise<void> {
  if (blobEnabled()) {
    const blobs = await listAll(key);
    if (blobs.length) await del(blobs.map((b) => b.url));
    return;
  }
  await rm(resolveKey(key), { recursive: true, force: true });
}

export async function copyFolder(from: string, to: string): Promise<void> {
  if (blobEnabled()) {
    const blobs = await listAll(from);
    const target = blobKey(to);
    await Promise.all(blobs.map((b) => copy(b.url, target + b.pathname.slice(from.length), { access: "private", addRandomSuffix: false, allowOverwrite: true })));
    return;
  }
  try {
    await cp(resolveKey(from), resolveKey(to), { recursive: true });
  } catch {
    // Nothing to copy: the source project has no files yet.
  }
}

/** URL the browser uses to load a stored file. The timestamp defeats caching after a re-upload. */
export function fileUrl(key: string): string {
  return `/api/files/${key}?v=${Date.now()}`;
}
