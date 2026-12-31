/**
 * File storage on the local disk. Everything goes through these four functions,
 * so moving to Supabase Storage or S3 later means replacing only this file.
 */
import { mkdir, readFile, rm, writeFile, cp } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.STORAGE_DIR ?? "./storage");

function resolveKey(key: string): string {
  const full = path.resolve(ROOT, key);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error("Invalid file path.");
  return full;
}

export async function putFile(key: string, bytes: Uint8Array): Promise<string> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return fileUrl(key);
}

export async function getFile(key: string): Promise<Buffer | null> {
  try {
    return await readFile(resolveKey(key));
  } catch {
    return null;
  }
}

export async function deleteFolder(key: string): Promise<void> {
  await rm(resolveKey(key), { recursive: true, force: true });
}

export async function copyFolder(from: string, to: string): Promise<void> {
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
