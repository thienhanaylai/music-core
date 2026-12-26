FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    mopidy mopidy-local gstreamer1.0-alsa gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-ugly gstreamer1.0-libav alsa-utils ca-certificates \
    python3-standard-imghdr \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/lib/mopidy /media/music \
    && chown -R mopidy:audio /var/lib/mopidy
COPY mopidy.conf /etc/mopidy/mopidy.conf
USER mopidy
EXPOSE 6680
ENTRYPOINT ["mopidy", "--config", "/etc/mopidy/mopidy.conf"]
