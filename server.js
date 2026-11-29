import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { createBareServer } from '@tomphttp/bare-server-node';
import { uvPath } from '@titaniumnetwork-dev/ultraviolet';
import yts from 'yt-search';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const bare = createBareServer('/bare/');
const server = http.createServer();
const PORT = process.env.PORT || 8080;

app.use(express.json());

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

function sanitizePath(rawPath) {
  const cleaned = (rawPath || '').toString().replace(/^\/+|\/+$/g, '');
  if (cleaned.includes('..')) return null;
  return cleaned;
}

// 1. Private Folder & PDF List
app.get('/api/docs', async (req, res) => {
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

    const files = data
      .filter((item) => item.id && item.name.toLowerCase().endsWith('.pdf'))
      .map((item) => {
        const fullPath = folderPath ? `${folderPath}/${item.name}` : item.name;
        return {
          name: item.name,
          path: fullPath,
          size: item.metadata?.size || 0,
          updatedAt: item.updated_at ? new Date(item.updated_at).toLocaleDateString() : '',
          url: `/api/docs/file?path=${encodeURIComponent(fullPath)}`,
        };
      });

    res.json({ folders, files });
  } catch (err) {
    console.error('Docs list error:', err);
    res.status(500).json({ folders: [], files: [] });
  }
});

// 2. Private PDF Stream
app.get('/api/docs/file', async (req, res) => {
  const filePath = sanitizePath(req.query.path);
  if (!filePath) return res.status(400).send('Invalid file path');

  try {
    const { data, error } = await supabase.storage.from('documents').download(filePath);
    if (error || !data) return res.status(404).send('Document not found');

    const buffer = Buffer.from(await data.arrayBuffer());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buffer);
  } catch (err) {
    console.error('Doc stream error:', err);
    res.status(500).send('Failed to load document');
  }
});

// 3. Server-Side Secret Code Verification
app.post('/api/verify', async (req, res) => {
  const code = (req.body?.code || '').toString().trim();
  if (!code) return res.json({ ok: false });

  try {
    const { data, error } = await supabase.rpc('verify_vault_code', {
      input_code: code,
    });
    res.json({ ok: !error && data === true });
  } catch {
    res.json({ ok: false });
  }
});

// 4. YouTube Search API (Videos, Shorts, Channels)
app.get('/api/yt/search', async (req, res) => {
  const q = (req.query.q || '').toString().trim();
  const filter = (req.query.filter || 'all').toString();
  if (!q) return res.json({ videos: [], channels: [] });

  try {
    const searchQuery = filter === 'shorts' ? `${q} #shorts` : q;
    const result = await yts(searchQuery);

    let videos = (result.videos || []).map((v) => ({
      id: v.videoId,
      title: v.title,
      author: v.author?.name || '',
      duration: v.timestamp || '',
      seconds: v.seconds || 0,
      thumbnail: v.thumbnail,
      isShort: (v.seconds > 0 && v.seconds <= 65) || v.url?.includes('/shorts/'),
    }));

    if (filter === 'shorts') {
      videos = videos.filter((v) => v.isShort || v.seconds <= 90);
    }

    const channels = (result.channels || []).slice(0, 8).map((c) => ({
      name: c.name,
      image: c.image || c.thumbnail || '',
      subs: c.subCountLabel || '',
    }));

    res.json({ videos: videos.slice(0, 24), channels });
  } catch (err) {
    console.error('YT search error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// 5. Serve built React app + public/ FIRST (so public/uv/uv.config.js overrides default)
app.use(express.static(path.join(__dirname, 'dist')));

// 6. Serve Ultraviolet v2 static files
app.use('/uv/', express.static(uvPath));

// 7. Guard /uv/service/* if SW is still waking up
app.all('/uv/service/*', (_req, res) => {
  res.status(503).send(`
    <html>
      <body style="background:#0a0a0a;color:#ccc;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;">
        <div>
          <p>Starting proxy...</p>
          <script>setTimeout(() => location.reload(), 800);</script>
        </div>
      </body>
    </html>
  `);
});

// 8. Fallback to React app
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// 9. Route Bare Server vs Express on HTTP & WebSockets
server.on('request', (req, res) => {
  if (bare.shouldRoute(req)) {
    bare.routeRequest(req, res);
  } else {
    app(req, res);
  }
});

server.on('upgrade', (req, socket, head) => {
  if (bare.shouldRoute(req)) {
    bare.routeUpgrade(req, socket, head);
  } else {
    socket.end();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
