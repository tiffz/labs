# Counting voice

Makes `public/count/voice/joe/`: the spoken count that Count Me In and the shared metronome play.

## Make it again

You need `ffmpeg` and Python 3.9 or later. Download `en_US-joe-medium.onnx` and `en_US-joe-medium.onnx.json` from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/joe/medium) (63 MB) into one folder outside the repo.

```bash
python3 -m venv /tmp/count-voice && /tmp/count-voice/bin/pip install piper-tts
/tmp/count-voice/bin/python tools/count-voice/generate.py <folder>/en_US-joe-medium.onnx public/count/voice/joe
```

Each run comes out slightly different, so listen before you commit it.

## License

Joe's recordings are [CC0](https://github.com/OHF-Voice/voice-datasets), and so is the base voice Joe was trained from ([model card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/joe/medium/MODEL_CARD)). Piper is GPL, but we only run it here; none of it ships. Check the model card before you use another voice: several Piper voices are for non-commercial use only.

Do not use the macOS `say` voices. Apple's license seems to rule out sharing them in public.

## Use a recording instead

Put `voice.wav` and `manifest.json` in a new folder under `public/count/voice/`, point `VoicePackLoader` at it, and update `src/shared/legal/borrowedAssets.ts` and the credits page. `voicePackLoader.test.ts` checks that every sound the metronome asks for is there.
