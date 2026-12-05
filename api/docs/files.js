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

  const filePath = sanitizePath(req.query.path);
  if (!filePath) return res.status(400).send('Invalid file path');

  try {
    const { data, error } = await supabase.storage.from('documents').download(filePath);
    if (error || !data) return res.status(404).send('Document not found');

    const buffer = Buffer.from(await data.arrayBuffer());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(buffer);
  } catch (err) {
    console.error('Doc stream error:', err);
    res.status(500).send('Failed to load document');
  }
}
