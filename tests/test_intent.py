import json,subprocess,unittest

class PromptTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases=json.loads(subprocess.check_output(['node','tests/intent.cjs'],text=True))

    def test_fractional_shift_and_single_goal(self):
        for i in (0,1):
            self.assertIn('52.1 px down to (322, 286.1)',self.cases[i]['prompt'])
        self.assertNotIn('asymmetric',self.cases[0]['prompt'])
        self.assertNotIn('badges',self.cases[1]['prompt'])

    def test_empty_project(self):
        self.assertNotIn('Project guidance',self.cases[3]['prompt'])
        self.assertIn('17 px left to (305, 234)',self.cases[3]['prompt'])

    def test_resize_without_typography(self):
        for row in self.cases[4:6]:
            self.assertIn('Resize',row['prompt'])
            self.assertNotIn('typeface',row['prompt'])

    def test_explicit_copy_and_move(self):
        self.assertIn('Explore trails',self.cases[-1]['prompt'])
        self.assertIn('(332, 236)',self.cases[-1]['prompt'])
        self.assertNotIn('Move',self.cases[-2]['prompt'])

if __name__=='__main__':
    unittest.main()
