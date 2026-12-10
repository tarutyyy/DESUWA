import re, subprocess, os
S=open('rive-project/scene.rml').read()
ENV=dict(os.environ,PATH=os.path.expanduser('~/.rive/bin')+':'+os.environ['PATH'])
def test_compiles():
    r=subprocess.run(['rive','rive-project','--verify'],env=ENV,capture_output=True,text=True); assert r.returncode==0,r.stdout
def test_no_raster():
    assert not re.search(r'<Image|ImageAsset|file=',S)
def test_independent_parts():
    for n in ['LeftEye','RightEye','LeftDrill','RightDrill','Ahoge','Body','GroundShadow','Bangs','BaseHair','FloatingBody','BackHair','FrontHair']:
        assert f'name="{n}"' in S,n
def test_transparent_background():
    assert 'EvalBackground' not in S
def test_no_eval_assets_in_riv():
    d=open('output/character.riv','rb').read() if os.path.exists('output/character.riv') else b''
    assert b'reference.png' not in d and b'\x89PNG' not in d
