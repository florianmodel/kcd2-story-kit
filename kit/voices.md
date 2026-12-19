# Voice production

Speech is optional. A project without speech configuration can be checked, built and released without recordings. Spoken NPC replies can be rendered separately. Player prompts remain silent.

## OpenRouter

An actor may configure speech as follows.

```json
{
  "speech": {
    "openrouter": { "model": "elevenlabs/eleven-v4", "voice": "alice", "direction": "wryly" }
  }
}
```

Configure each speaking actor before rendering. Set `OPENROUTER_API_KEY` in the environment or local `.env`. Rendering uses credits for missing recordings and sends each NPC line, optional bracketed direction, model and voice to the speech endpoint. Directions stay out of captions. Listen for accidentally spoken directions. The adapter expects signed little-endian 16-bit mono PCM at 24 kHz.

```sh
npm run kit -- voices demo openrouter --visemes
npm run kit -- release demo --voice=German
```

For --visemes, install Rhubarb Lip Sync on PATH or set KIT_RHUBARB to its executable. Omit the flag for audio alone. English recognition was tested with version 1.14.0.

Recordings and SHA-256 files live in `build/voices/<modid>/`. The cache key covers the entire request, including model, voice, direction and text. Reruns reuse verified recordings after partial failures. Rerun with --visemes to regenerate local timing. Back up the voice folder to avoid paying to replace deleted recordings. An OpenRouter cast requires an explicit alternate voice to use another provider.

The release command works offline with cached recordings. It requires FFmpeg with libvorbis on PATH or KIT_FFMPEG pointing to the executable. The --voice option also works on build and deploy. Select a language listed in kit.json. This selects the archive slot while the provider controls pronunciation and voice.

## Other providers

On Windows, provider sapi uses the installed default System.Speech voice. It requires Windows PowerShell and the .NET System.Speech assembly. Set `speech.sapi` to an installed voice name. With --visemes, the timeline records audio position and duration in 100 ns ticks, current and next viseme IDs and emphasis. SAPI may report repeated positions or positions beyond the recording. The kit preserves these as reportedTicks and computes ticks from cumulative pose durations, accounting for rounding against WAV length.

Alternatively supply a trusted local executable path. The adapter passes three arguments without a shell in this order

1. Request JSON path
2. Destination WAV path
3. Destination lip path

The JSON contains string fields id, actor and text, plus voice when speech.external is set. Write PCM RIFF/WAVE to the WAV path and optionally a nonempty matching lip asset to the lip path. A nonzero exit status fails rendering. Local .mjs adapters run with the current Node executable.

The manifest records sorted line IDs, content and file SHA-256 hashes and relative asset names. Output names derive from line IDs. Rendering validates WAV structure and lip nonemptiness before publishing. Existing outputs may be overwritten and obsolete files are retained. Select assets through the manifest. Providers can produce different audio across runs or installed voices.

## Dialogue packaging

The packer checks each current line against the manifest and WAV hash. Voiced dialogue uses measured WAV duration rounded up to a tenth of a second for ReferenceLength. Unvoiced lines use a text-length estimate.

The generated module sets VoiceNamespace to true and writes `Localization/<Language>.pak`. Mono Vorbis files use `dialog/kutnohorsko/<module>/<abbreviation>_<StringName>.ogg`. Each response retains its localized subtitle. The level directory must match the generated level graph. Set voicePrefix to the abbreviation corresponding to the actor's Skald voice ID.

Check a real conversation after restarting the game. A mounted archive alone cannot establish audible playback. Other levels and nested quests require separate verification. Match the archive slot to the active audio profile.

## Local mouth animation experiment

With recordings rendered using `--visemes`, run `npm run kit -- build demo --voice=German --local-facials` for a local experiment. This reads the selected language's facial catalogue and rule table from the game installation. The kit maps Rhubarb cues to 11 facial controls and writes a DBA for each reply alongside extended copies of both global lookups.

The resulting facial pak contains global overrides. Keep it out of release packages and avoid combining it with other overrides of those lookups. Only build accepts this flag. Subsequent builds or releases replace the staged folder.

Diagnostic poses from [facial.ts](facial.ts) can distinguish bound clips from idle motion. Pass copies to localFacialPack using diagnosticFacialPose with open or neutral. Compare successive replies with unchanged audio across cold starts. Natural phoneme accuracy and skipping need verification. Never put raw Rhubarb JSON, SAPI timelines or provider lip sidecars in dialogue archives.
