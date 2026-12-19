import { supabase, isSupabaseConfigured } from '../lib/supabase';

const BUCKET_NAME = 'class-files';

export interface FileUploadResult {
  fileUrl: string;
  storagePath: string;
  fileName: string;
  fileSize: number;
}

export const storageService = {
  /**
   * Upload a file (calendar, document, timetable export) to Supabase Storage.
   * Files are organized by class ID: classes/{classId}/{folder}/{timestamp}_{fileName}
   */
  async uploadFile(
    classId: string,
    folder: 'calendars' | 'timetables' | 'documents',
    file: File
  ): Promise<FileUploadResult> {
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `classes/${classId}/${folder}/${Date.now()}_${cleanFileName}`;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
        });

      if (error) {
        throw new Error(error.message || 'Failed to upload file to Supabase Storage.');
      }

      // Get public URL for the uploaded file
      const { data: urlData } = supabase.storage
        .from(BUCKET_NAME)
        .getPublicUrl(data.path);

      return {
        fileUrl: urlData.publicUrl || storagePath,
        storagePath: data.path,
        fileName: file.name,
        fileSize: file.size,
      };
    }

    // Fallback: create an object URL when running offline without Supabase configured
    const objectUrl = URL.createObjectURL(file);
    return {
      fileUrl: objectUrl,
      storagePath,
      fileName: file.name,
      fileSize: file.size,
    };
  },

  /**
   * Download or retrieve URL for a previously stored file
   */
  async getFileUrl(storagePath: string): Promise<string | null> {
    if (!storagePath) return null;

    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
        return data.publicUrl;
      } catch (err) {
        console.warn('Error retrieving public URL for file:', err);
      }
    }

    return storagePath;
  },

  /**
   * Delete a stored file from Supabase Storage by storage path or public URL.
   */
  async deleteFile(storagePathOrUrl?: string | null): Promise<void> {
    if (!storagePathOrUrl) return;

    let resolvedPath = storagePathOrUrl.trim();
    const publicMarker = `/object/public/${BUCKET_NAME}/`;
    const markerIdx = resolvedPath.indexOf(publicMarker);
    if (markerIdx !== -1) {
      resolvedPath = decodeURIComponent(resolvedPath.slice(markerIdx + publicMarker.length));
    }

    if (!resolvedPath || resolvedPath.startsWith('blob:') || resolvedPath.startsWith('http')) {
      return;
    }

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.storage.from(BUCKET_NAME).remove([resolvedPath]);
      if (error) {
        console.warn('Storage file deletion warning:', error.message);
      }
    }
  },
};
