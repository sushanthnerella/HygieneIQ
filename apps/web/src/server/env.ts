import path from 'node:path';

/** Read lazily so tests and the installer can set values before first use. */
export const env = {
  get mode(): 'cloud' | 'onprem' { return process.env.DEPLOYMENT_MODE === 'onprem' ? 'onprem' : 'cloud'; },
  get publicUrl() { return (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''); },
  /** On-prem: LAN address printed into QR codes, e.g. http://192.168.1.10:3000 */
  get lanUrl() { return (process.env.LAN_URL || '').replace(/\/$/, ''); },
  get dataDir() { return path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || './data'); },
  get secret() {
    const s = process.env.APP_SECRET;
    if (s && s.length >= 24) return s;
    if (process.env.NODE_ENV === 'production') throw new Error('APP_SECRET (24+ characters) must be set in production');
    return 'dev-only-secret-do-not-use-in-production';
  },
  /** Demo login code and demo controls. Off unless explicitly enabled. */
  get demo() { return process.env.DEMO_MODE === '1' || process.env.NODE_ENV === 'test'; },
  get visionUrl() { return (process.env.VISION_URL || 'http://127.0.0.1:8100').replace(/\/$/, ''); },
  get visionSecret() { return process.env.VISION_SHARED_SECRET || ''; },
  get aiProvider() { return (process.env.AI_PROVIDER || 'auto') as 'auto' | 'ollama' | 'fallback'; },
  get ollamaUrl() { return (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''); },
  get textModel() { return process.env.OLLAMA_TEXT_MODEL || 'qwen2.5:3b'; },
  get visionModel() { return process.env.OLLAMA_VISION_MODEL || 'gemma3:4b'; },
  get aiTimeoutMs() { return Number(process.env.AI_TIMEOUT_MS || 60_000); },
};
