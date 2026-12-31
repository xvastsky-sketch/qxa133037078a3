// Screen layout: item groups, 10 sample people, expressions, markers on the body. Text is [English, Japanese] pairs. Ranges and standard values are read from the library, not written here

export const GIRTHS = ["neck_cm", "bust_cm", "waist_cm", "hip_cm", "thigh_cm", "calf_cm"];
/** Names of the girths next to the body */
export const SHORT = { neck_cm: ["Neck", "首"], bust_cm: ["Bust", "胸"], waist_cm: ["Waist", "腰"], hip_cm: ["Hips", "お尻"], thigh_cm: ["Thigh", "太もも"], calf_cm: ["Calf", "ふくらはぎ"] };
export const GROUPS = {
  body: [[["Whole body", "全体"], ["height_cm", "body_fat_pct"]], [["Parts", "部位の太さ"], GIRTHS], [["Widths and lengths", "幅と長さ"], ["shoulder_width", "arm_length", "leg_length"]]],
  face: [
    [["Outline", "輪郭"], ["face_width_mm", "jaw_width_mm", "chin_length_mm", "chin_forward_mm", "face_fat_pct"]],
    [["Nose", "鼻"], ["nose_forward_mm", "nose_length_mm"]],
    [["Mouth", "口"], ["mouth_width_mm", "mouth_height_mm"]],
  ],
  eyes: [
    [["Shape", "形"], ["eye_size_pct", "eye_width_pct", "eye_open_pct", "eye_corner_mm", "upper_lid_mm", "lower_lid_mm", "iris_size_pct"]],
    [["Iris drawing", "瞳の描き込み"], ["iris_detail", "iris_highlight"]],
    [["Iris color", "瞳の色"], ["iris_right_hue_deg", "iris_right_saturation_pct", "iris_right_brightness_pct", "iris_left_hue_deg", "iris_left_saturation_pct", "iris_left_brightness_pct"]],
    [["Position", "位置"], ["eye_spacing_mm", "eye_height_mm", "eye_tilt_deg"]],
  ],
};
/** The two eyes, as they are on the screen: the model's right eye is on its left. Values are hue, saturation and brightness */
export const SIDES = [["right", ["Right eye", "右の目"]], ["left", ["Left eye", "左の目"]]];
export const IRIS = Object.fromEntries(SIDES.map(([side]) => [side, ["hue_deg", "saturation_pct", "brightness_pct"].map((k) => `iris_${side}_${k}`)]));
/** Drawings of the iris (iris_detail 0, 1, 2) */
export const DRAWINGS = [["None", "なし"], ["A Light", "A　控えめ"], ["C Fine", "C　細かい"]];
/** Without and with the white highlights (iris_highlight) */
export const HIGHLIGHT = [[1, ["On", "あり"]], [0, ["Off", "なし"]]];
/** Iris colors to choose from. The first is the library's standard */
export const COLOURS = [
  [["Green (standard)", "緑（標準）"], null], [["Light blue", "水色"], [188, 50, 90]], [["Blue", "青"], [212, 60, 85]], [["Purple", "紫"], [275, 45, 80]],
  [["Pink", "桃"], [330, 45, 92]], [["Red", "赤"], [355, 65, 80]], [["Amber", "琥珀"], [38, 72, 88]], [["Gray", "灰"], [220, 8, 75]],
];

export const LABELS = {
  height_cm: ["Height", "身長"], body_fat_pct: ["Body thickness", "体の太さ"], neck_cm: ["Neck", "首まわり"], bust_cm: ["Bust", "胸まわり"], waist_cm: ["Waist", "腰のくびれまわり"], hip_cm: ["Hips", "お尻まわり"], thigh_cm: ["Thigh", "太ももまわり"], calf_cm: ["Calf", "ふくらはぎまわり"],
  shoulder_width: ["Shoulder width", "肩幅"], arm_length: ["Arm length (vs. height)", "腕の長さ（身長に占める割合）"], leg_length: ["Leg length (vs. height)", "脚の長さ（身長に占める割合）"],
  face_width_mm: ["Face width", "顔の幅"], jaw_width_mm: ["Jaw width", "えらの幅"], chin_length_mm: ["Chin length", "あごの長さ"], chin_forward_mm: ["Chin projection", "あご先の出"], face_fat_pct: ["Face fullness", "顔の肉付き"],
  eye_spacing_mm: ["Eye spacing", "目の間隔"], eye_height_mm: ["Eye height", "目の高さ"], eye_tilt_deg: ["Eye tilt", "目の傾き"],
  eye_size_pct: ["Size", "大きさ"], eye_width_pct: ["Width", "幅"], eye_open_pct: ["Opening", "開き"], eye_corner_mm: ["Outer corner (up or down)", "目尻の高さ（つり・たれ）"], upper_lid_mm: ["Upper lid peak", "上まぶたの山"], lower_lid_mm: ["Lower lid height", "下まぶたの高さ"], iris_size_pct: ["Iris size", "瞳の大きさ"],
  iris_detail: ["Iris drawing", "瞳の描き込み"], iris_highlight: ["Highlights", "ハイライト"], ...Object.fromEntries(Object.values(IRIS).flatMap(([h, s, b]) => [[h, ["Hue", "色相"]], [s, ["Saturation", "鮮やかさ"]], [b, ["Brightness", "明るさ"]]])),
  nose_forward_mm: ["Nose projection", "鼻の高さ"], nose_length_mm: ["Nose length", "鼻の長さ"],
  mouth_width_mm: ["Mouth width", "口の幅"], mouth_height_mm: ["Mouth position", "口の位置"],
};

/** By name ending, the longer one first: unit, decimals, step, and whether written as a difference from standard */
const PART = ["%", 0, 1, true];
const KINDS = { size_pct: PART, width_pct: PART, open_pct: PART, hue_deg: [["°", "度"], 0, 1, false], cm: ["cm", 1, 0.1, false], mm: ["mm", 1, 0.1, true], deg: [["°", "度"], 1, 0.1, true], pct: ["%", 0, 1, false], width: [["×", "倍"], 2, 0.01, false], length: [["×", "倍"], 2, 0.01, false] };
export const kind = (name) => { const [unit, digits, step, signed] = KINDS[name.split("_").slice(-2).join("_")] ?? KINDS[name.split("_").pop()]; return { unit, digits, step, signed }; };

/** The 10 sample people. values makes, from the library's item list, the values of items that differ from standard. Chosen by how they look, not by round percentages */
export const PEOPLE = [
  [["Standard", "標準体型"], ["No changes", "何も変えない"], ["the standard body comes out as it is", "標準体型がそのまま出るか"], () => ({})],
  [["Petite", "小柄"], ["146 cm, slender", "身長 146cm、細め"], ["where the limbs and neck join", "手足と首のつながり"], () => ({ height_cm: 146, bust_cm: 61.3, waist_cm: 46.4, hip_cm: 72.1, thigh_cm: 42, calf_cm: 27.3, neck_cm: 21.9, shoulder_width: 0.97 })],
  [["Long legs", "長い脚"], ["166 cm, legs 1.05", "身長 166cm、脚 1.05"], ["hips and knees", "脚の付け根とひざ"], () => ({ height_cm: 166, leg_length: 1.05 })],
  [["Slim", "細い"], ["Thin all over", "全体に細い"], ["collarbones, ribs and underarms", "鎖骨・あばら・わき"], () => ({ bust_cm: 59.3, waist_cm: 44.9, hip_cm: 69.9, thigh_cm: 40.7, calf_cm: 26.4, neck_cm: 21.2, face_fat_pct: -8 })],
  [["Fuller", "太め"], ["Fullness: body 30, face 25", "肉付き 体30・顔25"], ["underarms, inner thighs, backs of the knees", "わき・内もも・ひざ裏"], () => ({ body_fat_pct: 30, face_fat_pct: 25 })],
  [["Large bust", "胸が大きい"], ["Bust +15%", "胸まわり +15%"], ["folds along the edge of the bust", "胸の縁の折れ"], () => ({ bust_cm: 75.8 })],
  [["Round face", "丸い顔"], ["Wider, shorter, fuller", "幅広・短め・ふっくら"], ["blush around the eyes and cheeks", "目の周りと頬の赤み"], () => ({ face_width_mm: 5, chin_length_mm: -5, jaw_width_mm: 2, eye_spacing_mm: 2, face_fat_pct: 40, eye_height_mm: -2, nose_length_mm: -1.5 })],
  [["Long face", "細長い顔"], ["Narrower, longer, leaner", "幅狭・長め・すっきり"], ["how the eyelids and mouth move", "まぶたと口の動き"], () => ({ face_width_mm: -6, chin_length_mm: 6, jaw_width_mm: -3, nose_forward_mm: 1, nose_length_mm: 2, eye_tilt_deg: 3, face_fat_pct: -10 })],
  [["Tall, slender", "細く長い"], ["180 cm, girths near standard", "身長 180cm、太さは標準並み"], ["elbows, knees and shoulders", "ひじ・ひざと肩"], () => ({ height_cm: 180, leg_length: 1.05, bust_cm: 66, waist_cm: 50, hip_cm: 78, thigh_cm: 45.2, calf_cm: 29.6, neck_cm: 23.5, shoulder_width: 1.05, face_width_mm: -5, chin_length_mm: 5, nose_forward_mm: 2, eye_tilt_deg: 4 })],
  [["Short, full", "小さく太い"], ["144 cm, fullness 50", "身長 144cm、肉付き 50"], ["belly, hips and inner thighs", "お腹・お尻・内もも"], () => ({ height_cm: 144, bust_cm: 77, waist_cm: 57, hip_cm: 84, thigh_cm: 48, calf_cm: 32, neck_cm: 26, shoulder_width: 1.03, body_fat_pct: 50, face_fat_pct: 60, face_width_mm: 6, chin_length_mm: -4, eye_spacing_mm: 2 })],
].map(([name, what, check, values]) => ({ name, what, check, values }));
export const FACES = [
  ["mouth", ["Mouth", "口"], { a: ["Ah", "あ"], i: ["Ee", "い"], u: ["Oo", "う"], e: ["Eh", "え"], o: ["Oh", "お"], smile: ["Smile", "笑顔"] }],
  ["eyes", ["Eyes", "目"], { blink: ["Blink", "まばたき"], joy: ["Joy", "笑い目"], wide: ["Wide", "見開き"], narrow: ["Narrow", "細め"], half: ["Half-closed", "ジト目"], glare: ["Glare", "怒り目"], droop: ["Sad", "悲しい目"], squint: ["Lower lids", "下まぶた"] }],
  ["brows", ["Eyebrows", "眉"], { raise: ["Raise", "上げる"], worry: ["Worry", "困る"], frown: ["Frown", "寄せる"], soft: ["Soft", "穏やか"] }],
];
/** Goes on top of the movements of the eyes, so it has a slider of its own */
export const SHRINK = ["shrink", ["Small irises", "瞳を小さく"]];
export const POSE_NAMES = { stand: ["Stand", "立つ"], arms_out: ["Arms out", "腕を横に伸ばす"], arms_up: ["Arms up", "腕を上げる"], walk: ["Walk", "歩く"], sit: ["Sit", "座る"], squat: ["Squat", "しゃがむ"] };

/** Where to draw the line of the touched item. A height on the standard body (m; "Where it is measured" in body_gen/README.md), a bone name, or a part name */
export const PLACES = {
  height_cm: { top: true }, neck_cm: { y: 1.317 }, bust_cm: { y: 1.165 }, waist_cm: { y: 1.035 }, hip_cm: { y: 0.83 }, thigh_cm: { y: 0.755 }, calf_cm: { y: 0.37 },
  shoulder_width: { bone: "leftUpperArm" }, arm_length: { bone: "leftHand" }, leg_length: { y: 0.795 },
  face_width_mm: { nose: true }, jaw_width_mm: { y: 1.3735 }, chin_length_mm: { chin: true }, chin_forward_mm: { chin: true }, face_fat_pct: { y: 1.3735 },
  nose_forward_mm: { nose: true }, nose_length_mm: { nose: true }, mouth_width_mm: { y: 1.3735 }, mouth_height_mm: { y: 1.3735 },
  eye_spacing_mm: { part: "iris" }, eye_height_mm: { part: "iris" }, eye_tilt_deg: { part: "iris" },
  ...Object.fromEntries(["eye_size_pct", "eye_width_pct", "eye_open_pct", "eye_corner_mm", "upper_lid_mm", "lower_lid_mm", "iris_size_pct"].map((n) => [n, { part: "iris" }])),
};
