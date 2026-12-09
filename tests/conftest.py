import os

# anime.database refuses to import without a Mongo URI; connecting is lazy, so a dummy is fine.
os.environ.setdefault("MONGO_URI", "mongodb://localhost:1")
