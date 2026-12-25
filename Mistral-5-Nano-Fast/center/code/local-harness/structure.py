"""Syntax and markup observations only. Run in an isolated Python interpreter."""
import ast,json,sys,re
from html.parser import HTMLParser
from collections import Counter

class Syntax(ast.NodeVisitor):
 def __init__(self):
  self.data=dict(defs=[],calls=[],deps=[],partial=False,parseErrors=0)
  self.scope='module'
  self.visited=0
 def add(self,key,values):
  if len(self.data[key])>=512:self.data['partial']=True
  else:self.data[key].append(values)
 def visit(self,node):
  self.visited+=1
  if self.visited>150000:self.data['partial']=True;return
  return super().visit(node)
 def declared(self,node,kind):
  self.add('defs',[node.name[:84],node.lineno,kind])
  before=self.scope;self.scope=node.name[:84]
  self.generic_visit(node);self.scope=before
 def visit_ClassDef(self,node):self.declared(node,'class')
 def visit_FunctionDef(self,node):self.declared(node,'function')
 def visit_AsyncFunctionDef(self,node):self.declared(node,'async')
 def visit_ImportFrom(self,node):
  base='.'*node.level+(node.module or '')
  if node.module:self.add('deps',[base[:144],node.lineno])
  for n in node.names:
   if n.name!='*':
    self.add('deps',[(base+('.'if node.module else '')+n.name)[:144],node.lineno])
 def visit_Import(self,node):
  for n in node.names:self.add('deps',[n.name[:144],node.lineno])
 def visit_Call(self,node):
  fn=node.func;items=[]
  while isinstance(fn,ast.Attribute)and len(items)<6:
   items.append(fn.attr);fn=fn.value
  if isinstance(fn,ast.Name):items.append(fn.id)
  if items:self.add('calls',['.'.join(reversed(items))[:84],node.lineno,self.scope])
  self.generic_visit(node)
def python(src):
 worker=Syntax()
 try:worker.visit(ast.parse(src.lstrip('\ufeff'),mode='exec'))
 except (SyntaxError,ValueError,RecursionError):worker.data.update(partial=True,parseErrors=1)
 return worker.data
class Markup(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True)
  self.ids={};self.links=[];self.labels=set();self.controls=[];self.issues=[]
  self.wrapped=[];self.title=False;self.lang=False;self.full=False
  self.buttons=[];self.count=0
 def note(self,code,row):
  if len(self.issues)<128:self.issues.append([code,row])
 def handle_starttag(self,tag,attrs):
  self.count+=1
  if self.count>25000:raise ValueError('too many elements')
  a={k:(v or '').strip()for k,v in attrs};line=self.getpos()[0]
  ident=a.get('id','')
  if ident:
   if ident in self.ids:self.note('duplicate_id',line)
   else:self.ids[ident]=line
  if tag=='html':self.full=True;self.lang=bool(a.get('lang'))
  if tag=='title':self.title=True
  if tag=='a' and a.get('href','').startswith('#')and len(a['href'])>1:self.links.append(('broken_anchor',a['href'][1:],line))
  if tag=='label':
   target=a.get('for','');self.wrapped.append(target)
   if target:self.labels.add(target);self.links.append(('broken_label',target,line))
  for k in ['aria-labelledby','aria-describedby','aria-controls']:
   if k in a:
    for token in a[k].split()[:24]:self.links.append(('broken_'+k.replace('-','_'),token,line))
  if tag=='img'and'alt'not in a and a.get('role')not in ('none','presentation')and a.get('aria-hidden')!='true':self.note('missing_alt',line)
  implicit=bool(self.wrapped and (not self.wrapped[-1]or self.wrapped[-1]==ident))
  named=bool(a.get('aria-label') or a.get('aria-labelledby') or a.get('title'))
  if tag in ('input','textarea','select') and a.get('type','').lower()not in ('hidden','button','submit','reset','image') and 'hidden'not in a and a.get('aria-hidden')!='true':
   if not implicit and not named:self.controls.append((ident,line))
  if tag=='button':self.buttons.append([line,named])
  if self.buttons and tag=='img'and a.get('alt'):self.buttons[-1][1]=True
 def handle_startendtag(self,tag,attrs):
  self.handle_starttag(tag,attrs);self.handle_endtag(tag)
 def handle_endtag(self,tag):
  if tag=='label'and self.wrapped:self.wrapped.pop()
  if tag=='button'and self.buttons:
   row,ok=self.buttons.pop()
   if not ok:self.note('unnamed_button',row)
 def handle_data(self,data):
  if self.buttons and data.strip():self.buttons[-1][1]=True
 def report(self):
  for code,key,line in self.links:
   if key not in self.ids:self.note(code,line)
  for key,line in self.controls:
   if not key or key not in self.labels:self.note('unlabeled_control',line)
  if self.full and not self.lang:self.note('missing_lang',1)
  if self.full and not self.title:self.note('missing_title',1)
  return dict(elements=self.count,issues=sorted(self.issues,key=lambda v:v[1]),partial=len(self.issues)>=128)
def html(src):
 m=Markup()
 try:m.feed(src);m.close();return m.report()
 except (ValueError,AssertionError,RecursionError):return dict(elements=m.count,issues=[['parse_incomplete',m.getpos()[0]]],partial=True)
if __name__=='__main__':
 jobs=json.load(sys.stdin)
 print(json.dumps([html(f['text'])if f['name'].lower().endswith(('.htm','.html'))else python(f['text'])for f in jobs],ensure_ascii=True))
