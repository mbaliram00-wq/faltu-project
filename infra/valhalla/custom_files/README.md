# Valhalla custom files (dev)

Empty by default — the Valhalla image autogenerates `config.json` on startup and
serves `/status` with zero tiles.

**Offline mode (optional):** drop a small OSM extract here and build tiles:

```bash
docker compose --profile platform exec valhalla bash -c \
  'valhalla_build_tiles -c /custom_files/config.json /custom_files/europe-latest.osm.pbf'
```

`< 50MB` pbf keeps the build under a few minutes. Without tiles the routing
engine answers `sources_to_targets` with an error, and the app's ETA provider
fails open to haversine (see `packages/modules/eta`). Full tile pipeline is out
of scope for dev — see `docs/DEV_INFRA.md` §Valhalla.