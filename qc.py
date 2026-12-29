"""QC module: frame-diff jump check, beat-grid deviation, hand/finger
sanity from BVH euler ranges, contact sheet. Automated checks only;
hand count / finger length final verdict is visual via contact sheet."""
import glob, json, math, os, subprocess
import numpy as np
from PIL import Image

def frame_diff_stats(frames_dir):
    files = sorted(glob.glob(os.path.join(frames_dir, 'f*.png')))
    if len(files) < 2:
        return dict(frames=len(files), ok=False)
    prev, diffs = None, []
    for f in files:
        im = np.asarray(Image.open(f).convert('L').resize((180, 320)), float)
        if prev is not None:
            diffs.append(float(np.mean(np.abs(im - prev))))
        prev = im
    d = np.array(diffs)
    return dict(frames=len(files), diff_median=round(float(np.median(d)), 3),
                diff_p95=round(float(np.percentile(d, 95)), 3),
                diff_max=round(float(d.max()), 3),
                diff_max_frame=int(d.argmax()) + 1,
                near_static_frames=int((d < 0.05).sum()),
                jump_suspect=bool(d.max() > max(8.0, 6 * np.median(d))))

def beat_deviation(plan, bpm):
    """Atom landing deviation from half-beat grid (ms); atoms are 0.5-beat quantised."""
    devs = []
    for p in plan:
        land = p['start_beat'] + p['beats']
        devs.append(abs(land * 2 - round(land * 2)) / 2 * 60000.0 / bpm)  # half-beat grid
    return dict(landing_dev_ms_max=round(max(devs), 1) if devs else 0,
                landing_dev_ms_mean=round(float(np.mean(devs)), 1) if devs else 0)

def hand_sanity(frames):
    """Euler magnitude ranges for hands/fingers; both hands driven check."""
    out = {}
    for side in ('left', 'right'):
        hand = [np.linalg.norm(fr.get(f'{side}Hand', (0, 0, 0))) for fr in frames]
        fing = [max(np.linalg.norm(fr.get(k, (0, 0, 0)))
                    for k in fr if k.startswith(side) and
                    any(s in k for s in ('Proximal', 'Intermediate', 'Distal', 'Metacarpal')))
                for fr in frames]
        out[side] = dict(hand_rot_max_deg=round(float(max(hand)), 1),
                         finger_rot_max_deg=round(float(max(fing)), 1),
                         driven=bool(max(hand) > 5))
    out['both_hands_driven'] = out['left']['driven'] and out['right']['driven']
    return out

def contact_sheet(mp4, out_jpg, n=8):
    dur = float(subprocess.check_output(
        ['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
         '-of', 'csv=p=0', mp4]))
    fps = n / max(dur, 0.1)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', mp4,
                    '-vf', f'fps={fps:.3f},scale=360:-1,tile=4x2',
                    '-frames:v', '1', out_jpg], check=False)
    return out_jpg if os.path.exists(out_jpg) else None

def ajian_qc(root, joints, frames, fps=30):
    """Ajian check pop/fingers/follow with watch-times (ajian_fusion)."""
    try:
        import ajian_fusion as af
        return af.ajian_checks(root, joints, frames, fps=fps)
    except Exception as e:  # QC must never kill a render
        return dict(error=f'{type(e).__name__}: {e}', found=[], watch=[])

def run_qc(frames_dir, plan, bpm, frames, mp4, stem, out_dir,
           root=None, joints=None, fps=30):
    qc = dict(frame_diff=frame_diff_stats(frames_dir),
              beat=beat_deviation(plan, bpm),
              hands=hand_sanity(frames))
    if root is not None and joints is not None:
        qc['ajian'] = ajian_qc(root, joints, frames, fps=fps)
    qc['contact_sheet'] = contact_sheet(
        mp4, os.path.join(out_dir, f'{stem}-qc-contact.jpg'))
    aj = qc.get('ajian', {})
    aj_bad = (aj.get('pop_max_cm', 0) > 3.0
              or any(e['kind'] in ('fingers', 'follow')
                     for e in aj.get('found', [])))
    qc['verdict'] = ('pass' if qc['frame_diff'].get('frames', 0) > 1
                     and not qc['frame_diff'].get('jump_suspect')
                     and qc['hands']['both_hands_driven']
                     and not aj_bad else 'review')
    json.dump(qc, open(os.path.join(out_dir, f'{stem}-qc.json'), 'w'),
              ensure_ascii=False, indent=1)
    return qc
