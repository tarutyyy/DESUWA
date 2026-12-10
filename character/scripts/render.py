"""Render the current geometry with the real Rive runtime (CLI headless) on white (eval) -> png."""
import subprocess, sys, os, shutil
def render(png,eval_dir='/tmp/char_eval'):
    os.makedirs(eval_dir,exist_ok=True)
    subprocess.run([sys.executable,'scripts/generate_scene.py','--out',eval_dir,'--white-bg'],check=True,stdout=subprocess.DEVNULL)
    open(eval_dir+'/rive.yaml','w').write('name: character-eval\n')
    env=dict(os.environ,PATH=os.path.expanduser('~/.rive/bin')+':'+os.environ['PATH'])
    r=subprocess.run(['rive',eval_dir,'--screenshot='+os.path.abspath(png)],env=env,capture_output=True,text=True)
    if r.returncode: raise RuntimeError(r.stdout+r.stderr)
if __name__=='__main__': render(sys.argv[1])
