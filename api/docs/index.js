import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

function sanitizePath(rawPath) {
  const cleaned = (rawPath || '').toString().replace(/^\/+|\/+$/g, '');
  if (cleaned.includes('..')) return null;
  return cleaned;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end();

  const folderPath = sanitizePath(req.query.path);
  if (folderPath === null) return res.status(400).json({ folders: [], files: [] });

  try {
    const { data, error } = await supabase.storage
      .from('documents')
      .list(folderPath, { sortBy: { column: 'name', order: 'asc' } });

    if (error || !data) return res.status(500).json({ folders: [], files: [] });

    const folders = data
      .filter((item) => !item.id && item.name !== '.emptyFolderPlaceholder')
      .map((item) => ({
        name: item.name,
        path: folderPath ? `${folderPath}/${item.name}` : item.name,
      }));

    const pdfItems = data.filter(
      (item) => item.id && item.name.toLowerCase().endsWith('.pdf')
    );

    const filePaths = pdfItems.map((item) =>
      folderPath ? `${folderPath}/${item.name}` : item.name
    );

    let signedUrlMap = {};
    if (filePaths.length > 0) {
      const { data: signedData } = await supabase.storage
        .from('documents')
        .createSignedUrls(filePaths, 3600);

      if (signedData) {
        for (const entry of signedData) {
          if (entry.path && entry.signedUrl) {
            signedUrlMap[entry.path] = entry.signedUrl;
          }
        }
      }
    }

    const files = pdfItems.map((item) => {
      const fullPath = folderPath ? `${folderPath}/${item.name}` : item.name;
      return {
        name: item.name,
        path: fullPath,
        size: item.metadata?.size || 0,
        updatedAt: item.updated_at ? new Date(item.updated_at).toLocaleDateString() : '',
        url: signedUrlMap[fullPath] || `/api/docs/file?path=${encodeURIComponent(fullPath)}`,
      };
    });

    res.status(200).json({ folders, files });
  } catch (err) {
    console.error('Docs list error:', err);
    res.status(500).json({ folders: [], files: [] });
  }
}
