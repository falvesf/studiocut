import sys
import os
import numpy as np
import soundfile as sf
import onnxruntime as ort


def stft_stereo(audio, n_fft=6144, hop=1024):
    """audio: shape (2, N) float32 -> spec: shape (4, n_fft//2, T) float32"""
    pad = n_fft // 2
    padded = np.pad(audio, ((0, 0), (pad, pad)), mode="reflect")
    win = np.hanning(n_fft + 1)[:-1].astype(np.float32)

    n_samples = padded.shape[1]
    n_frames = 1 + (n_samples - n_fft) // hop
    if n_frames <= 0:
        padded = np.pad(padded, ((0, 0), (0, n_fft)), mode="constant")
        n_frames = 1 + (padded.shape[1] - n_fft) // hop

    # Vectorized framing via stride_tricks
    shape = (2, n_frames, n_fft)
    strides = (padded.strides[0], padded.strides[1] * hop, padded.strides[1])
    frames = np.lib.stride_tricks.as_strided(padded, shape=shape, strides=strides)
    windowed = frames * win[None, None, :]
    spec_complex = np.fft.rfft(windowed, n=n_fft, axis=-1)  # (2, T, n_fft//2 + 1)
    spec_complex = spec_complex[:, :, : n_fft // 2].transpose(0, 2, 1)  # (2, 3072, T)

    out = np.empty((4, n_fft // 2, n_frames), dtype=np.float32)
    out[0] = spec_complex[0].real
    out[1] = spec_complex[0].imag
    out[2] = spec_complex[1].real
    out[3] = spec_complex[1].imag
    return out


def istft_stereo(spec, length, n_fft=6144, hop=1024):
    """spec: shape (4, n_fft//2, T) -> audio: shape (2, length) float32"""
    n_frames = spec.shape[2]
    full_bins = n_fft // 2 + 1
    c_spec = np.zeros((2, full_bins, n_frames), dtype=np.complex64)
    c_spec[0, : n_fft // 2, :] = spec[0] + 1j * spec[1]
    c_spec[1, : n_fft // 2, :] = spec[2] + 1j * spec[3]

    frames = np.fft.irfft(c_spec.transpose(0, 2, 1), n=n_fft, axis=-1).astype(np.float32)
    win = np.hanning(n_fft + 1)[:-1].astype(np.float32)
    win_sq = win * win

    pad = n_fft // 2
    out_len = (n_frames - 1) * hop + n_fft
    audio_out = np.zeros((2, out_len), dtype=np.float32)
    norm = np.zeros(out_len, dtype=np.float32)

    for t in range(n_frames):
        s = t * hop
        audio_out[:, s : s + n_fft] += frames[:, t, :] * win[None, :]
        norm[s : s + n_fft] += win_sq

    norm = np.maximum(norm, 1e-8)
    audio_out /= norm[None, :]
    return audio_out[:, pad : pad + length]


def separate_instrumental(input_wav, output_wav, model_path):
    audio, sr = sf.read(input_wav, dtype="float32", always_2d=True)
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    elif audio.shape[1] > 2:
        audio = audio[:, :2]

    audio = audio.T  # (2, N)
    orig_len = audio.shape[1]

    n_fft = 6144
    hop = 1024
    dim_t = 256
    chunk_samples = hop * (dim_t - 1)
    overlap = chunk_samples // 2
    step = chunk_samples - overlap

    # Load ONNX session (DirectML GPU first, fallback CPU)
    sess_opts = ort.SessionOptions()
    sess_opts.log_severity_level = 3
    providers = ["DmlExecutionProvider", "CPUExecutionProvider"]
    session = ort.InferenceSession(model_path, sess_options=sess_opts, providers=providers)
    input_name = session.get_inputs()[0].name
    print(f"[VocalAI] Provider ativo: {session.get_providers()[0]}", flush=True)

    # Pad audio to cover full chunks
    if orig_len < chunk_samples:
        pad_right = chunk_samples - orig_len
    else:
        rem = (orig_len - chunk_samples) % step
        pad_right = (step - rem) % step
    audio_padded = np.pad(audio, ((0, 0), (0, pad_right)), mode="constant")
    total_len = audio_padded.shape[1]

    out_acc = np.zeros((2, total_len), dtype=np.float32)
    weight_acc = np.zeros(total_len, dtype=np.float32)
    fade_win = np.hanning(chunk_samples).astype(np.float32)

    pos = 0
    chunk_idx = 0
    total_chunks = max(1, 1 + (total_len - chunk_samples) // step)
    while pos + chunk_samples <= total_len:
        chunk = audio_padded[:, pos : pos + chunk_samples]
        spec = stft_stereo(chunk, n_fft=n_fft, hop=hop)  # (4, 3072, T)
        if spec.shape[2] < dim_t:
            spec = np.pad(spec, ((0, 0), (0, 0), (0, dim_t - spec.shape[2])), mode="constant")
        elif spec.shape[2] > dim_t:
            spec = spec[:, :, :dim_t]

        inp = spec[None, :, :, :]  # (1, 4, 3072, 256)
        pred = session.run(None, {input_name: inp})[0][0]  # (4, 3072, 256)
        inst_chunk = istft_stereo(pred, chunk_samples, n_fft=n_fft, hop=hop)

        # Preserve edges at very start and very end without fade-out attenuation
        w = fade_win.copy()
        if pos == 0:
            w[:overlap] = 1.0
        if pos + chunk_samples >= total_len:
            w[-overlap:] = 1.0

        out_acc[:, pos : pos + chunk_samples] += inst_chunk * w[None, :]
        weight_acc[pos : pos + chunk_samples] += w
        pos += step
        chunk_idx += 1
        if chunk_idx % 5 == 0 or chunk_idx == total_chunks:
            print(f"[VocalAI] Progresso: {chunk_idx}/{total_chunks}", flush=True)

    weight_acc = np.maximum(weight_acc, 1e-8)
    result = (out_acc / weight_acc[None, :])[:, :orig_len]
    peak = np.max(np.abs(result))
    if peak > 0.99:
        result = result * (0.98 / peak)

    sf.write(output_wav, result.T, sr, subtype="PCM_16")
    print("[VocalAI] Concluido com sucesso.", flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print("Uso: separate_vocals.py <input.wav> <output.wav> <model.onnx>")
        sys.exit(1)
    separate_instrumental(sys.argv[1], sys.argv[2], sys.argv[3])
