import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { VoiceLine } from './graph.ts';

type Line = Pick<VoiceLine, 'id' | 'actor' | 'text' | 'speech'>;
export function speakerVoice(line: Line, provider: string) {
  if (provider === 'openrouter') return line.speech?.openrouter?.voice;
  const voice = line.speech?.[provider === 'sapi' ? 'sapi' : 'external'];
  if (line.speech?.openrouter && !voice)
    throw new Error('Render voices with OpenRouter for ' + line.actor + ' or configure the alternate voice explicitly');
  return voice;
}
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export function wavSeconds(b: Buffer): number {
  const fail = (): never => { throw new Error('Invalid PCM WAV'); };
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' ||
      b.readUInt32LE(4) + 8 !== b.length || b.toString('ascii', 8, 12) !== 'WAVE') fail();
  let bytesPerSecond = 0, dataBytes = 0;
  for (let p = 12; p < b.length;) {
    if (p + 8 > b.length) fail();
    const tag = b.toString('ascii', p, p + 4), n = b.readUInt32LE(p + 4);
    const start = p + 8;
    if (start + n > b.length) fail();
    if (tag === 'fmt ') {
      if (n < 16 || b.readUInt16LE(start) !== 1 || !b.readUInt16LE(start + 2) ||
          !b.readUInt32LE(start + 4) || !b.readUInt16LE(start + 12) ||
          !b.readUInt16LE(start + 14)) fail();
      bytesPerSecond = b.readUInt32LE(start + 4) * b.readUInt16LE(start + 12);
    }
    if (tag === 'data') dataBytes += n;
    p = start + n + (n % 2);
    if (p > b.length) fail();
  }
  if (!bytesPerSecond || !dataBytes) fail();
  return dataBytes / bytesPerSecond;
}

// SAPI receives paths as arguments; all user text is read from JSON.
const sapi = `
param([string]$Request, [string]$Wav, [string]$Timeline)
$ErrorActionPreference = 'Stop'
$r = Get-Content -LiteralPath $Request -Raw -Encoding UTF8 | ConvertFrom-Json
Add-Type -AssemblyName System.Speech
if ($Timeline) {
  Add-Type -ReferencedAssemblies ([System.Speech.Synthesis.SpeechSynthesizer].Assembly.Location) -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Speech.Synthesis;
public class VisemeCapture {
  public class Pose {
    public long ticks;
    public int viseme, nextViseme;
    public long durationTicks;
    public string emphasis;
  }
  public readonly List<Pose> poses = new List<Pose>();
  public void Attach(SpeechSynthesizer s) { s.VisemeReached += OnViseme; }
  private void OnViseme(object sender, VisemeReachedEventArgs e) {
    poses.Add(new Pose { ticks = e.AudioPosition.Ticks, viseme = e.Viseme,
      nextViseme = e.NextViseme, durationTicks = e.Duration.Ticks,
      emphasis = e.Emphasis.ToString() });
  }
}
'@
  $capture = New-Object VisemeCapture
}
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if ($r.voice) { $s.SelectVoice([string]$r.voice) }
  if ($Timeline) { $capture.Attach($s) }
  $s.SetOutputToWaveFile($Wav)
  $s.Speak([string]$r.text)
} finally { $s.Dispose() }
if ($Timeline) {
  $json = ConvertTo-Json -InputObject @($capture.poses.ToArray()) -Depth 5
  [System.IO.File]::WriteAllText($Timeline, $json, (New-Object System.Text.UTF8Encoding($false)))
}
`;

export function renderVoices(lines: Line[], outDir: string, provider: string, options: { visemes?: boolean } = {}): void {
  if (!provider.trim()) throw new Error('Provider required');
  if (options.visemes && provider !== 'sapi') throw new Error('Viseme capture requires sapi');
  const ids = new Set<string>();
  for (const l of lines) {
    if (!l || typeof l.id !== 'string' || !l.id.trim() || typeof l.actor !== 'string' ||
        !l.actor.trim() || typeof l.text !== 'string' || !l.text.trim() || ids.has(l.id))
      throw new Error('Invalid or duplicate voice line');
    speakerVoice(l,provider);
    ids.add(l.id);
  }
  const ordered = [...lines].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const temp = mkdtempSync(join(tmpdir(), 'kit-voices-'));
  try {
    const entries = [];
    for (const l of ordered) {
      const stem = hash(l.id);
      const request = join(temp, 'request.json'), wav = join(temp, stem + '.wav'), lip = join(temp, stem + '.lip');
      const timeline = join(temp, stem + '.visemes.json');
      const voice = speakerVoice(l,provider);
      writeFileSync(request, JSON.stringify({ id: l.id, actor: l.actor, text: l.text, voice }));
      const args = [request, wav, lip];
      // Use a temporary script for reliable Windows argument handling.
      let result;
      if (provider === 'sapi') {
        const script = join(temp, 'sapi.ps1');
        writeFileSync(script, sapi);
        result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, request, wav, ...(options.visemes ? [timeline] : [])], { shell: false, encoding: 'utf8' });
      } else if (provider.endsWith('.mjs')) {
        result = spawnSync(process.execPath, [resolve(provider), ...args], { shell: false, encoding: 'utf8' });
      } else {
        result = spawnSync(resolve(provider), args, { shell: false, encoding: 'utf8' });
      }
      if (result.error || result.status !== 0) throw new Error('Voice provider failed: ' + (result.error?.message ?? result.stderr));
      const audio = readFileSync(wav);
      const seconds = wavSeconds(audio);
      const lipData = existsSync(lip) ? readFileSync(lip) : undefined;
      if (lipData && !lipData.length) throw new Error('Empty lip asset');
      let timelineData = options.visemes ? readFileSync(timeline) : undefined;
      if (timelineData) {
        const poses: unknown = JSON.parse(timelineData.toString('utf8'));
        if (!Array.isArray(poses) || !poses.length || poses.some(p =>
          !p || !Number.isSafeInteger(p.ticks) || p.ticks < 0 ||
          !Number.isInteger(p.viseme) || !Number.isInteger(p.nextViseme) ||
          !Number.isSafeInteger(p.durationTicks) || p.durationTicks < 0))
          throw new Error('Invalid viseme timeline');
        // AudioPosition can repeat or run past the file. SAPI's individual
        // durations track the recording closely, subject to millisecond rounding.
        const total = poses.reduce((sum,p) => sum + p.durationTicks, 0);
        const ticks = Math.round(seconds * 1e7);
        if (!total || Math.abs(total - ticks) > Math.max(100000,poses.length * 10000))
          throw new Error('Pose durations disagree with WAV length');
        let elapsed = 0;
        const corrected = poses.map(p => {
          const start = Math.round(elapsed / total * ticks);
          elapsed += p.durationTicks;
          return {...p, reportedTicks:p.ticks, ticks:start, durationTicks:Math.round(elapsed / total * ticks) - start};
        });
        timelineData = Buffer.from(JSON.stringify(corrected,null,2) + '\n');
        writeFileSync(timeline,timelineData);
      }
      entries.push({ id: l.id, actor: l.actor, text: l.text, voice, contentHash: hash(JSON.stringify([l.id, l.actor, l.text, ...(voice ? [voice] : [])])),
        wav: stem + '.wav', wavHash: hash(audio), lip: lipData ? stem + '.lip' : null, lipHash: lipData ? hash(lipData) : null,
        ...(timelineData ? { visemes: stem + '.visemes.json', visemesHash: hash(timelineData) } : {}) });
    }
    mkdirSync(outDir, { recursive: true });
    for (const e of entries) {
      copyFileSync(join(temp, e.wav), join(outDir, e.wav));
      if (e.lip) copyFileSync(join(temp, e.lip), join(outDir, e.lip));
      if (e.visemes) copyFileSync(join(temp, e.visemes), join(outDir, e.visemes));
    }
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ version: 1, provider, lines: entries }, null, 2) + '\n');
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
