"""Ten windows at once load, and the program ends after the last one. python3 checks/test_windows.py"""
from pathlib import Path
import subprocess,sys,time,os,tempfile
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent; T=tempfile.mkdtemp(); env={**os.environ,'LOCALAPPDATA':T}
def run(quiet):
  s=subprocess.Popen([sys.executable,'-c',f"import sys;from flowcraft import app;app.window=lambda u:print('w');app.QUIET={quiet};app.main(['--folder','{T}/d','--port','8972'])"],cwd=ROOT,env=env,stdout=subprocess.DEVNULL); time.sleep(1.5); return s
s=run(4)
try:
  with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=next((c for c in ("/usr/bin/google-chrome","/usr/bin/chromium") if os.path.exists(c)),None),args=['--no-sandbox']); c=b.new_context(); P=[]
    for i,n in enumerate(['pro','poster','photo','data','schema','proto','hub','about','pro','poster']):
        p=c.new_page(); t=time.time(); r=p.goto(f'http://127.0.0.1:8972/flowcraft-{n}.html',timeout=15000); P.append(p); print(i+1,n,r.status,round(time.time()-t,1))
    for p in P[:-1]: p.close()
    time.sleep(7); one=s.poll() is None; print('one window left, program runs:',one); P[-1].close(); 
    for _ in range(40):
        time.sleep(.5)
        if s.poll() is not None: break
    end=s.poll() is not None; print('all closed, program ended:',end); b.close(); assert one and end
finally: s.terminate()
