import base from './playwright.config';

const server = [base.webServer].flat()[0]!;
export default {
  ...base, testDir: 'e2e-offline',
  webServer: { ...server, env: { ...server.env, DEPLOYMENT_MODE: 'onprem', LAN_URL: 'http://localhost:3190' } },
};
