import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { methods, type InitializeResponse, type SessionConfigOption, type SessionNotification } from '@agentclientprotocol/sdk';
import { AcpProcessWorker } from './acp-process.js';
import { privateDir, requireCommand, VERSION, workerEnv, type Config, type PermissionMode } from './config.js';
import { bounded } from './worker.js';

const cliMode = 'default';
const backgroundLogin = (config: Config) => config.env.SEEKWING_AGY_AUTH || 'cached';

// A plan prompt alone does not block writes. CLI deny rules cover direct editing
// tools as well as the shell, and take priority over the interactive preset.
function profileSettings(mode: PermissionMode) {
  const deny = ['unsandboxed(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)'];
  const edits = ['write_file(*)', 'command(*)'];
  return {
    agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false,
    permissions: mode === 'read-only' ? { deny: [...deny, ...edits] } : { deny, ask: edits },
  };
}

function normalized(options: SessionConfigOption[]) {
  return options.map(option => option.id === 'thought_level' ? { ...option, id: 'reasoning_effort' } : option);
}
function selected(options: SessionConfigOption[] | undefined | null, id: string) {
  const item = options?.find(option => option.id === id);
  return item && 'currentValue' in item ? item.currentValue : undefined;
}

export class AgyWorker extends AcpProcessWorker {
  protected readonly label = 'Antigravity';
  private settingsFile = '';
  private currentMode: unknown;

  protected async launch() {
    await requireCommand(this.config, 'agy');
    const config = this.config;
    const env = workerEnv(config.env, 'agy');
    const auth = backgroundLogin(config);
    // Cached sign-in never silently switches to a billable API-key route.
    if (auth !== 'gemini-api-key') delete env.GEMINI_API_KEY;
    delete env.GOOGLE_API_KEY;
    if (auth !== 'agent-platform') {
      delete env.GOOGLE_APPLICATION_CREDENTIALS;
      delete env.GOOGLE_CLOUD_PROJECT;
      delete env.GOOGLE_CLOUD_LOCATION;
    }
    await this.checkHooks();
    const key = createHash('sha256').update(this.workspace).digest('hex');
    const root = path.join(config.stateDir, 'agy', key, this.permissionMode);
    const app = path.join(root, 'antigravity-cli');
    await privateDir(app);
    if (await realpath(app) !== path.join(await realpath(config.stateDir), 'agy', key, this.permissionMode, 'antigravity-cli')) {
      throw new Error('Unexpected Antigravity profile path. Refusing to overwrite a linked directory.');
    }
    this.settingsFile = path.join(app, 'settings.json');
    const temp = this.settingsFile + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify(profileSettings(this.permissionMode)), { mode: 0o600, flag: 'wx' });
      await rename(temp, this.settingsFile);
    } finally { await unlink(temp).catch(() => {}); }
    return { command: config.agyCommand, args: ['acp', '--sandbox', '--disable-telemetry',
      '--include-default-customizations=false', '--gemini-dir', root], env };
  }

  private async checkHooks() {
    // Project command hooks can run separately from the ACP tool approval loop.
    const hook = path.join(this.workspace, '.agents', 'hooks.json');
    const exists = await lstat(hook).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (exists) throw new Error('Antigravity workspace hooks run outside ACP permission decisions. Use an isolated checkout without .agents/hooks.json.');
  }

  protected validateAgent(info: InitializeResponse) {
    if (info.agentInfo?.name !== 'Antigravity ACP Server' || !info.agentCapabilities?.sessionCapabilities?.resume ||
        !info.agentCapabilities?.sessionCapabilities?.close) {
      throw new Error('Expected the official Antigravity ACP Server with resume and close support. Check agy acp --help.');
    }
  }

  private requireReviewMode(options: SessionConfigOption[] | undefined) {
    this.currentMode = selected(options, 'mode');
    if (this.currentMode !== cliMode) throw new Error('Antigravity did not confirm default review mode. No prompt was sent.');
  }

  async openSession(sessionId?: string) {
    if (!this.agentInfo || !this.connection || this.stopped) throw new Error('Antigravity worker is not available.');
    const auth = backgroundLogin(this.config);
    try {
      if (auth !== 'cached') {
        if (!this.agentInfo.authMethods?.some(option => option.id === auth)) throw new Error('Antigravity does not advertise the selected authentication method.');
        if (auth === 'gemini-api-key' && !this.config.env.GEMINI_API_KEY?.trim()) throw new Error('Set GEMINI_API_KEY in the environment launching SeekWing.');
        await bounded(this.connection.agent.request(methods.agent.authenticate, {methodId:auth}),
          this.config.startupTimeoutMs, 'Antigravity authentication timed out.');
      }
      const session = await super.openSession(sessionId);
      const options = session.configOptions && selected(session.configOptions, 'mode') === cliMode
        ? session.configOptions : (await super.setOption('mode', cliMode)).configOptions;
      this.requireReviewMode(options);
      if (typeof selected(options,'model') !== 'string') throw new Error('Antigravity did not confirm a model. No prompt was sent.');
      return { ...session, configOptions: normalized(options) };
    } catch (error) {
      if ((error as {code?:number})?.code === -32000 || /authentication required/i.test(String(error))) {
        throw new Error(auth === 'cached'
          ? 'Antigravity sign-in required. Run agy acp --login for your Google account, then retry inspect_models. No prompt was sent.'
          : 'Antigravity rejected the chosen authentication method. Check SEEKWING_AGY_AUTH and the selected credentials.');
      }
      throw error;
    }
  }

  async setOption(id: string, value: string) {
    if (this.stopped || !['model','reasoning_effort'].includes(id)) throw new Error('Antigravity cannot change this option.');
    const result = await super.setOption(id === 'reasoning_effort' ? 'thought_level' : id, value);
    this.requireReviewMode(result.configOptions);
    return { ...result, configOptions: normalized(result.configOptions) };
  }

  protected sessionUpdate(event: SessionNotification) {
    if (!this.sessionId || event.sessionId !== this.sessionId) return;
    if (event.update.sessionUpdate === 'config_option_update') {
      this.currentMode = selected(event.update.configOptions, 'mode');
      this.onUpdate({ ...event, update: { ...event.update, configOptions: normalized(event.update.configOptions) } });
    } else {
      if (event.update.sessionUpdate === 'current_mode_update') this.currentMode = event.update.currentModeId;
      this.onUpdate(event);
    }
  }

  async prompt(text: string) {
    await this.checkHooks();
    const actual = JSON.parse(await readFile(this.settingsFile,'utf8'));
    const expected = profileSettings(this.permissionMode);
    if (actual.agentMode !== expected.agentMode || actual.toolPermission !== expected.toolPermission ||
        actual.allowNonWorkspaceAccess !== false || !isDeepStrictEqual(actual.permissions, expected.permissions) ||
        this.currentMode !== cliMode) {
      throw new Error('Antigravity permission settings changed before submission. No prompt was sent.');
    }
    return super.prompt(text);
  }
}

export async function agyDoctor(config: Config) {
  await privateDir(config.stateDir);
  const worker = new AgyWorker(config,'doctor-'+randomUUID(),config.stateDir,'read-only',()=>{},async()=>({outcome:{outcome:'cancelled'}}));
  try {
    const protocol = await worker.start();
    await worker.stop();
    const method = backgroundLogin(config);
    return { version:VERSION, command:config.agyCommand, protocol,
      authentication:{method, verified:false, advertised:method === 'cached' ? undefined : protocol.authMethods?.some(m=>m.id===method)},
      defaultRoute:{provider:'agy-cli', model:config.agyModel ?? 'native-default'},
      note:'Handshake only. Run inspect_models to confirm Antigravity login and available models without a prompt.',
      warnings:worker.stderr ? [worker.stderr] : [] };
  } finally { await worker.stop(); }
}
