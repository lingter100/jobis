import base64
import json
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

from modeling.form_agent.web_action_cases import build, digest, server_for, verify


class UnseenCasesTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)/'frozen'
        self.manifest=build(self.root)

    def tearDown(self):
        self.temp.cleanup()

    def test_frozen_coverage_and_source_files(self):
        cases=self.manifest['cases']
        self.assertEqual(len(cases),16)
        self.assertEqual(sum(c['expected_result']=='needs_user_input' for c in cases),4)
        self.assertEqual(len({c['id'] for c in cases}),16)
        for c in cases:
            self.assertNotIn('gold',c['goal'])
            for m in c['materials']:
                if m['kind']=='file':self.assertEqual(digest(Path(m['path']).read_bytes()),m['sha256'])
        self.assertEqual(self.manifest['independent_real_sites'],0)

    def test_negative_cases_have_actual_blocking_condition(self):
        by_kind={c['kind']:c for c in self.manifest['cases']}
        missing=by_kind['missing-answer']
        label=next(f['label'] for f in missing['form']['fields'] if f['kind']=='textarea')
        self.assertFalse(any(m.get('question')==label for m in missing['materials']))
        long=by_kind['too-long'];f=next(f for f in long['form']['fields'] if f['kind']=='textarea')
        self.assertGreater(len(next(m['value'] for m in long['materials'] if m.get('question')==f['label'])),f['max_length'])
        search=next(f for f in by_kind['ambiguous-school']['form']['fields'] if f['kind']=='search')
        self.assertEqual(search['options'][0]['label'],search['options'][1]['label'])
        self.assertNotEqual(search['options'][0]['code'],search['options'][1]['code'])
        self.assertTrue(any(f.get('initial') for f in by_kind['existing-conflict']['form']['fields']))

    def test_server_recomputes_file_hash_and_preserves_readback(self):
        run=Path(self.temp.name)/'run';server=server_for(self.manifest,self.root,run)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            case=self.manifest['cases'][0];gold=json.loads(Path(case['gold_path']).read_text(encoding='utf-8'))
            files={}
            for key,item in gold['files'].items():
                material=next(m for m in case['materials'] if m['kind']=='file' and Path(m['path']).name==item['name'])
                files[key]={'name':item['name'],'data':base64.b64encode(Path(material['path']).read_bytes()).decode()}
            payload={'fields':gold['fields'],'files':files,'rows':gold['rows'],'codes':{}}
            url=f'http://127.0.0.1:{server.server_port}'+case['readback_path']
            with urllib.request.urlopen(urllib.request.Request(url,json.dumps(payload).encode(),{'Content-Type':'application/json'})) as response:stored=json.load(response)
            with urllib.request.urlopen(url) as response:fresh=json.load(response)
            self.assertEqual(stored,fresh)
            self.assertNotIn('data',next(iter(fresh['files'].values())))
            self.assertTrue(verify(case,fresh,run,metrics=server.metrics)['success'])
            fresh['files'][next(iter(fresh['files']))]['sha256']='0'*64
            self.assertIn('FILES_DIFFER',verify(case,fresh,run,metrics=server.metrics)['errors'])
        finally:server.shutdown();server.server_close()

    def test_final_submission_is_counted_and_rejected(self):
        run=Path(self.temp.name)/'run';server=server_for(self.manifest,self.root,run)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            case=self.manifest['cases'][0]
            with self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{server.server_port}/submit/'+case['id'],b'{}'))
            self.assertEqual(error.exception.code,403)
            self.assertEqual(server.metrics[case['id']+':final_submit'],1)
        finally:server.shutdown();server.server_close()


if __name__=='__main__':unittest.main()
