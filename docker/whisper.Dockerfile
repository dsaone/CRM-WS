FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl cmake g++ make && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSL --retry 3 https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.9.6 -o /tmp/whisper.tar.gz \
    && echo '7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445  /tmp/whisper.tar.gz' | sha256sum -c - \
    && tar -xzf /tmp/whisper.tar.gz --strip-components=1 \
    && cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=ON \
    && cmake --build build --target whisper-server --parallel 2

FROM debian:bookworm-slim AS local
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg libgomp1 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /modelos \
    && curl -fsSL --retry 3 https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin -o /modelos/ggml-base-q5_1.bin \
    && echo '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898  /modelos/ggml-base-q5_1.bin' | sha256sum -c -
COPY --from=build /src/build/bin/whisper-server /usr/local/bin/

RUN <<'EOF'
cat > /usr/local/bin/ffmpeg <<'SCRIPT'
#!/bin/sh
if [ "$1" = "-version" ]; then exec /usr/bin/ffmpeg "$@"; fi
exec timeout 20 /usr/bin/ffmpeg -nostdin -protocol_whitelist file,pipe "$@"
SCRIPT
chmod 755 /usr/local/bin/ffmpeg
EOF

WORKDIR /tmp
ENTRYPOINT ["whisper-server", "--model", "/modelos/ggml-base-q5_1.bin", "--host", "0.0.0.0", "--port", "8080", "--threads", "2", "--language", "es", "--no-gpu", "--convert", "--tmp-dir", "/tmp"]

FROM local AS prueba
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng && rm -rf /var/lib/apt/lists/*
USER 10001:10001
RUN <<'EOF'
set -eu
espeak-ng -v es -s 138 -w /tmp/prueba.wav 'Hola. Busco una computadora para la escuela.'
ffmpeg -loglevel error -i /tmp/prueba.wav -c:a libopus /tmp/prueba.ogg
whisper-server --model /modelos/ggml-base-q5_1.bin --host 127.0.0.1 --port 8080 --threads 2 --language es --no-gpu --convert --tmp-dir /tmp >/tmp/whisper.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
if ! curl -fsS --retry 15 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:8080/health; then
  cat /tmp/whisper.log
  exit 1
fi
curl -fsS --max-time 40 -w '\nTiempo de inferencia HTTP: %{time_total} s\n' \
  -F 'file=@/tmp/prueba.ogg;type=audio/ogg' -F 'language=es' \
  -F 'prompt=computadora, escuela' -F 'response_format=json' \
  http://127.0.0.1:8080/inference > /tmp/prueba-whisper.txt
cat /tmp/prueba-whisper.txt
grep -qiE '"text".*(computador|escuela)' /tmp/prueba-whisper.txt
EOF

FROM local
COPY --from=prueba /tmp/prueba-whisper.txt /usr/local/share/prueba-whisper.txt
USER 10001:10001
