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
        from .eq import install_eq_patch, start_eq_server
        from .relay import start_relay_server

        install_eq_patch()
        start_eq_server()
        start_relay_server()
        registry.add("backend", YouTubeBridgeBackend)
