import init from 'replicad-opencascadejs';
import * as r from 'replicad';
import { buildStepParts, stepBlob } from './step.js';

let ready, loaded = false;
self.onmessage = async ({ data }) => {
  try {
    ready ??= (async () => {
      self.postMessage({ progress: 'CADエンジンを読み込み中…(約23 MB)' });
      r.setOC(await init({ locateFile: () => data.wasmUrl }));
    })();
    await ready;
    loaded = true;
    self.postMessage({ progress: `STEPを作成中…(穴 ${data.dirs.length}個)` });
    self.postMessage({ blob: stepBlob(buildStepParts(data.p, data.dirs)) });
  } catch (e) {
    self.postMessage({ error: loaded ? e?.message || String(e) : 'CADエンジンを読み込めません。インターネット接続を確認してください' });
    if (!loaded) ready = undefined;
  }
};
