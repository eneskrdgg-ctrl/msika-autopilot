'use strict';

const fs = require('node:fs');
const path = require('node:path');

async function resolveEpisodeVideo(cfg, episode) {
  if (cfg.localMediaDir && episode.assetName) {
    const localCandidate = path.join(cfg.localMediaDir, episode.assetName);
    if (fs.existsSync(localCandidate)) {
      const size = fs.statSync(localCandidate).size;
      return { filePath: localCandidate, sizeBytes: size, temporary: false };
    }
  }

  if (!episode.videoUrl) {
    throw new Error(`Bolum icin videoUrl veya LOCAL_MEDIA_DIR bulunamadi (${episode.id}).`);
  }

  fs.mkdirSync(cfg.tmpDir, { recursive: true });
  const fileName = path.basename(episode.assetName || `${episode.id}.mp4`);
  const destPath = path.join(cfg.tmpDir, fileName);

  const res = await fetch(episode.videoUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Video indirilemedi (HTTP ${res.status}): ${episode.videoUrl}`);
  }
  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (buf.length < 1024) {
    throw new Error(`Indirilen video beklenmedik sekilde kucuk (${buf.length} byte): ${episode.videoUrl}`);
  }
  fs.writeFileSync(destPath, buf);
  return { filePath: destPath, sizeBytes: buf.length, temporary: true };
}

function cleanupTempFile(fileInfo) {
  if (fileInfo && fileInfo.temporary && fileInfo.filePath && fs.existsSync(fileInfo.filePath)) {
    try {
      fs.unlinkSync(fileInfo.filePath);
    } catch {
      // ignore cleanup error
    }
  }
}

module.exports = {
  resolveEpisodeVideo,
  cleanupTempFile,
};
