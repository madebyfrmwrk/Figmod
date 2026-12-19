# Builds the app's shortcut catalog from two dumps taken in Figma's page: its shortcut panel's rows (panel.json)
# and its own table of actions and shortcuts for every keyboard layout (dump.json).
import json, sys, re
K = sys.argv[1]; out = sys.argv[2]
panel = json.load(open(K + '/panel.json'))['results'][0]['value']['tabs']
dump = json.load(open(K + '/dump.json'))['results'][0]['value']
defaults = dump['defaults']; us = defaults['US_QWERTY']

# A panel row that stands for two actions, as the actions it stands for.
PAIRS = {
    'bold-and-italic': [('toggle-bold', 'Bold'), ('text-toggle-italic', 'Italic')],
    'bulleted-and-numbered-list': [('text-toggle-unordered-list', 'Bulleted list'), ('text-toggle-ordered-list', 'Numbered list')],
    'text-font-size-adjust': [('text-font-size-decrease', 'Decrease font size'), ('text-font-size-increase', 'Increase font size')],
    'text-bold-adjust': [('text-bold-decrease', 'Decrease font weight'), ('text-bold-increase', 'Increase font weight')],
    'text-letter-spacing-adjust': [('text-letter-spacing-decrease', 'Decrease letter spacing'), ('text-letter-spacing-increase', 'Increase letter spacing')],
    'text-line-height-adjust': [('text-line-height-decrease', 'Decrease line height'), ('text-line-height-increase', 'Increase line height')],
    'align-left-right': [('align-left', 'Align left'), ('align-right', 'Align right')],
    'align-top-bottom': [('align-top', 'Align top'), ('align-bottom', 'Align bottom')],
    'align-centers': [('align-horizontal-center', 'Align horizontal centers'), ('align-vertical-center', 'Align vertical centers')],
    'distribute-spacing': [('distribute-horizontal-spacing', 'Distribute horizontal spacing'), ('distribute-vertical-spacing', 'Distribute vertical spacing')],
}
ORDER = ['Tools', 'View', 'Zoom', 'Text', 'Shape', 'Selection', 'Edit', 'Transform', 'Arrange', 'Components']

def label(row):
    text = row['text']
    for original, shown in us.get(row['action'], []):
        if text.endswith(shown): text = text[:-len(shown)]; break
    # What is left of the keys the panel draws its own way: the globe key, Enter and Tab spelt out.
    return re.sub(r'[🌐↑↓↩⇥⇧⌘⌥⌃⎋⌫].*$', '', text).strip()

seen, sections, skipped = set(), [], []
def add(rows, action, name):
    if action in seen: return
    if action not in us: skipped.append(action); return
    seen.add(action); rows.append({'action': action, 'name': name})
for tab in ORDER:
    rows = []
    for row in panel[tab]:
        if row['action'] in PAIRS:
            for action, name in PAIRS[row['action']]: add(rows, action, name)
        else: add(rows, row['action'], label(row))
    if tab == 'Tools':                                    # the one row of the Essential tab that is nowhere else
        for row in panel['Essential']:
            if row['action'] == 'toggle-menu': add(rows, 'toggle-menu', 'Actions…')
    sections.append({'name': tab, 'rows': rows})

names = {'UNKNOWN': None, 'US_QWERTY': 'U.S. QWERTY', 'DVORAK': 'U.S. Dvorak', 'GERMAN': 'German', 'FRENCH_AZERTY': 'French', 'HIRAGANA_KANA': 'Japanese', 'UK_MAC': 'U.K. (Mac)', 'UK_PC': 'U.K. (PC)',
         'SWEDISH': 'Swedish', 'FINNISH': 'Finnish', 'DANISH': 'Danish', 'NORWEGIAN': 'Norwegian', 'ITALIAN': 'Italian', 'SPANISH': 'Spanish', 'SPANISH_LATAM': 'Spanish (Latin America)',
         'CHINESE': 'Chinese', 'PORTUGUESE': 'Portuguese', 'KOREAN': 'Korean'}
layouts = [{'id': k, 'name': v} for k, v in names.items() if v]
# Every layout's defaults in full for U.S. QWERTY, and for the others only where they differ from it.
table = {'US_QWERTY': us}
for k in names:
    if k in ('UNKNOWN', 'US_QWERTY'): continue
    t = defaults[k]
    table[k] = {a: t.get(a) for a in sorted(set(us) | set(t)) if t.get(a) != us.get(a)}
# The Mac's input sources Figma knows a layout for (sources.json, from its own table).
sources = [{'prefix': a, 'layout': b} for a, b in json.load(open(K + '/sources.json'))['results'][0]['value']]
json.dump({'sections': sections, 'layouts': layouts, 'defaults': table, 'inputSources': sources}, open(out, 'w'), ensure_ascii=False, indent=1, sort_keys=False)
print('rows', sum(len(s['rows']) for s in sections), '| skipped (not a remappable action):', sorted(set(skipped)))
for s in sections: print(s['name'].ljust(11), len(s['rows']), '|', ', '.join(r['name'] + ' [' + us[r['action']][0][1] + ']' for r in s['rows']))
