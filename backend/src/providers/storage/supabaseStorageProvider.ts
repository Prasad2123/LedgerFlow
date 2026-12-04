import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ServiceUnavailableError } from '../../utils/errors.js';
import type { FileStorageProvider, FileUploadInput } from '../interfaces.js';

export class SupabaseStorageProvider implements FileStorageProvider {
  private readonly client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    if (!supabaseUrl || !serviceRoleKey) {
      throw new ServiceUnavailableError('Supabase storage is not configured');
    }
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async upload(input: FileUploadInput): Promise<{ path: string; url: string }> {
    const { error } = await this.client.storage.from(input.bucket).upload(input.path, input.buffer, {
      contentType: input.contentType,
      upsert: false,
    });
    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
    const url = await this.getSignedUrl(input.bucket, input.path, 3600);
    return { path: input.path, url };
  }

  async delete(bucket: string, path: string): Promise<void> {
    await this.client.storage.from(bucket).remove([path]);
  }

  async getSignedUrl(bucket: string, path: string, expiresInSeconds = 3600): Promise<string> {
    const { data, error } = await this.client.storage
      .from(bucket)
      .createSignedUrl(path, expiresInSeconds);
    if (error || !data) {
      throw new Error(`Failed to generate signed URL: ${error?.message}`);
    }
    return data.signedUrl;
  }
}

