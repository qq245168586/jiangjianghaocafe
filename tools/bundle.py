"""Build a portable review + source bundle without toolchains and local credentials."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import os

root = Path(__file__).resolve().parents[1]
output = root / 'output'
archive = output / '姜姜好咖啡-多端研发交付.zip'
skip = {'node_modules','dist','build','.gradle','.kotlin','.local','.e2e','.tools','.git',
        '.idea','.hvigor','.cxx','oh_modules','xcuserdata','DerivedData','__pycache__',
        '.appanalyzer','tmp','.cache','.DS_Store','.vscode','libs','Pods','local.properties',
        'libkn_api.h','xcdebugger','cmake-build-debug'}
banned = {'.p8','.key','.pem','.jks','.keystore','.cer','.p12','.log','.app','.apk','.hap','.mobileprovision','.so','.dylib','.class','.db','.swp','.xcuserstate','.enc','.csr','.pfx','.der','.sqlite','.sqlite3','.tgz','.zip','.trace','.har'}
def collect(start):
    for base, dirs, files in os.walk(root/start):
        dirs[:]=sorted(d for d in dirs if d not in skip and not (Path(base)/d).is_symlink())
        for name in sorted(files):
            if name in skip or name.startswith('.cafe-') or (name.startswith('.env') and name != '.env.example'): continue
            path=Path(base)/name
            if path.suffix not in banned and path.is_file() and not path.is_symlink():yield path.relative_to(root)
files=[Path(s) for s in ['README.md','.gitignore','package.json','package-lock.json','output/姜姜好咖啡-研发与设计评审.html',
                        'output/姜姜好咖啡-粤语主视觉.png','output/姜姜好咖啡-粤语主视觉.svg',
                        'output/研发评审预览.png','output/姜姜好咖啡-设计评审.html','output/三端设计预览.png','harmony/env.sh',
                        'output/姜姜好咖啡-交互与测试验收.html','output/acceptance.json']]
for where in ['brand','apps','packages','tools','server','docs','contracts','src','diagrams','output/pdf','output/品牌素材',
              'output/png']:
    files.extend(collect(where))
with ZipFile(archive,'w',compression=ZIP_DEFLATED,compresslevel=6) as z:
    for rel in sorted(set(files)):
        z.write(root/rel, 'jiangjianghao/'+str(rel))
with ZipFile(archive) as z:
    assert z.testzip() is None
    for must in ['apps/staff/gradlew','apps/staff/gradle/wrapper/gradle-wrapper.jar',
                 'apps/staff/composeApp/src/commonMain/kotlin/cafe/App.kt','apps/staff/ark/composeApp/build.gradle.kts',
                 'apps/staff/iosApp/CafeStaffHost.xcodeproj/project.pbxproj','apps/staff/harmonyApp/entry/src/main/ets/pages/Index.ets',
                 'server/go.mod','server/go.sum','server/internal/wechatpay/handler.go',
                 'apps/staff/contracts.json','apps/mini/contracts.json','apps/web/contracts.json',
                 'tools/acceptance/build.cjs','tools/verify.cjs','contracts/interaction.v1.lock.json',
                 'contracts/openapi.local.json','apps/mini/src/app.json','apps/web/src/App.tsx']:
        assert 'jiangjianghao/'+must in z.namelist(),must
    assert not any(f.endswith('.vue') or '/node_modules/' in f for f in z.namelist())
    for name in z.namelist():
        if Path(name).suffix in {'.ts','.tsx','.kt','.go','.html','.json','.md','.json5','.properties','.xml','.sh','.cjs','.mjs'}:
            content=z.read(name)
            assert not any(x in content for x in [b'-----BEGIN PRIVATE KEY-----',b'-----BEGIN RSA PRIVATE KEY-----',b'-----BEGIN OPENSSH PRIVATE KEY-----',str(Path.home()).encode()+b'/']),name
    print(archive.name,len(z.namelist()),'files',round(archive.stat().st_size/1024/1024,1),'MiB')

# A shareable design edition containing no code, environment files or development data.
design = output / '姜姜好咖啡-完整设计包.zip'
base = '姜姜好咖啡/'
with ZipFile(design,'w',compression=ZIP_DEFLATED,compresslevel=6) as z:
    for rel in ['姜姜好咖啡-设计评审.html','姜姜好咖啡-粤语主视觉.png','姜姜好咖啡-粤语主视觉.svg','三端设计预览.png']:
        z.write(output/rel, base+rel)
    for folder in ['pdf','png','品牌素材']:
        for f in sorted(collect('output/'+folder)):
            if f.suffix in {'.svg','.png','.pdf'}:
                z.write(root/f,base+str(f.relative_to('output')))
    for f in ['页面索引.md','产品需求文档.md']:
        z.write(root/'docs'/f,base+'资料/'+f)
    for f in sorted(collect('diagrams')):
        if f.suffix in {'.mmd','.svg'}: z.write(root/f,base+'资料/关系与时序/'+f.name)
with ZipFile(design) as z:
    assert z.testzip() is None
    assert len([f for f in z.namelist() if f.startswith(base+'png/') and f.endswith('.png')])==166
    assert len([f for f in z.namelist() if f.endswith('.pdf')])==6
    for f in z.namelist():
        if Path(f).suffix in {'.html','.md','.svg','.mmd'}:
            assert '屿焙' not in z.read(f).decode('utf8'),f
    print(design.name,len(z.namelist()),'files',round(design.stat().st_size/1024/1024,1),'MiB')
