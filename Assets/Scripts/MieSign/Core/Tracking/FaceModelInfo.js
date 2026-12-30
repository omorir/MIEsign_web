// 目の追跡に使うモデル（MediaPipe Face Landmarker、Apache License 2.0。元: Core/Tracking/FaceModelInfo.cs）。
// 版が変わると目の位置の値が変わるので、配布物とファイルのハッシュで固定し、計測の記録に残す（決定ログ）。
// Web 版は配布物の face_landmarker.task をそのまま MediaPipe Tasks Vision（JS）に渡す（中の 3 つの tflite は Unity 版と同じもの）。

export const FaceModelInfo = Object.freeze({
  BundleName: 'face_landmarker.task',
  BundleVersion: 'float16/1',
  BundleSize: 3758596,
  BundleSha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  SourceUrl: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  License: 'Apache License 2.0',

  /** 同梱の置き場所（ページからの相対パス）。 */
  BundlePath: 'Assets/MieSign/Models/face_landmarker.task',

  /** 配布物の中の tflite（Unity 版が取り出して使っていたもの。中身はここと同じ）。 */
  Files: Object.freeze([
    Object.freeze({ name: 'face_detector.tflite', size: 229746, sha256: 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f' }),
    Object.freeze({ name: 'face_landmarks_detector.tflite', size: 2553590, sha256: 'c7d54204ce0448474c7f3fa9af494787c0965cbdd6f20fc72867e43046bd43d5' }),
    Object.freeze({ name: 'face_blendshapes.tflite', size: 955312, sha256: '4f36dded049db18d76048567439b2a7f58f1daabc00d78bfe8f3ad396a2d2082' }),
  ]),

  /** 計測の記録に残す短い名前。 */
  get Signature() { return this.BundleName + ' ' + this.BundleVersion + ' sha256:' + this.BundleSha256.substring(0, 16); },
});

/** モデルを動かす部品の版（Web 版：MediaPipe Tasks Vision の JS と WASM）。計測の記録の tracker に残す。 */
export const TrackerInfo = Object.freeze({
  Library: '@mediapipe/tasks-vision',
  LibraryVersion: '1.4.0',
  LibraryPath: 'Assets/Plugins/MediaPipe/tasks-vision-1.4.0',
  /** 動画モード・顔は最大 2 つ（1 つにすると MediaPipe が特徴点をなめらかにするため。決定ログ「なめらか化はしない」）。 */
  Settings: 'VIDEO numFaces=2 smoothing=off',
  get Signature() { return this.Library + ' ' + this.LibraryVersion + ' (' + this.Settings + ')'; },
});
