import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileStorageProvider, FileUploadInput } from '../interfaces.js';

export class LocalStorageProvider implements FileStorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  async upload(input: FileUploadInput): Promise<{ path: string; url: string }> {
    const safePath = input.path.replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(this.baseDir, input.bucket, safePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, input.buffer);
    return {
      path: safePath,
      url: `/api/v1/storage/${encodeURIComponent(input.bucket)}/${safePath}`,
    };
  }

  async delete(bucket: string, filePath: string): Promise<void> {
    const safePath = filePath.replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(this.baseDir, bucket, safePath);
    await fs.rm(fullPath, { force: true });
  }

  async getSignedUrl(bucket: string, filePath: string): Promise<string> {
    const safePath = filePath.replace(/^(\.\.[/\\])+/, '');
    return `/api/v1/storage/${encodeURIComponent(bucket)}/${safePath}`;
  }
}

