from setuptools import setup

setup(
    name="Mopidy-YT-Bridge",
    version="0.1.0",
    description="Mopidy backend that plays YouTube audio via yt-dlp",
    packages=["yt_bridge"],
    package_data={"yt_bridge": ["ext.conf"]},
    install_requires=[],
    entry_points={"mopidy.ext": ["yt_bridge = yt_bridge:Extension"]},
)
