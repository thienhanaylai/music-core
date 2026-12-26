import pathlib

from mopidy import config, ext

__version__ = "0.1.0"


class Extension(ext.Extension):
    dist_name = "Mopidy-YT-Bridge"
    ext_name = "yt_bridge"
    version = __version__

    def get_default_config(self):
        return config.read(pathlib.Path(__file__).parent / "ext.conf")

    def setup(self, registry):
        from .backend import YouTubeBridgeBackend

        registry.add("backend", YouTubeBridgeBackend)
