FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    mopidy mopidy-local gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly gstreamer1.0-alsa gstreamer1.0-libav \
    alsa-utils ca-certificates python3-standard-imghdr python3-pip python3-setuptools curl unzip \
    && rm -rf /var/lib/apt/lists/* \
    && pip3 install --no-cache-dir --break-system-packages "yt-dlp>=2026.12.12" \
    && curl -fsSL -o /tmp/deno.zip \
         "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip" \
    && unzip -o /tmp/deno.zip -d /usr/local/bin \
    && chmod +x /usr/local/bin/deno \
    && rm -f /tmp/deno.zip \
    && mkdir -p /var/lib/mopidy /media/music \
    && chown -R mopidy:audio /var/lib/mopidy
COPY yt_bridge /tmp/yt_pkg/yt_bridge
COPY yt_setup.py /tmp/yt_pkg/setup.py
RUN pip3 install --no-cache-dir --break-system-packages --no-deps /tmp/yt_pkg \
    && rm -rf /tmp/yt_pkg
COPY mopidy.conf /etc/mopidy/mopidy.conf
USER mopidy
EXPOSE 6680
ENTRYPOINT ["mopidy", "--config", "/etc/mopidy/mopidy.conf"]
