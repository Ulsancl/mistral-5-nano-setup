'use strict';
// A short-lived AST worker. Parse text only. No project compiler options, file resolution or emitted code.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=path.join(__dirname,'vendor-ts','typescript.cjs');
if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!=='3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675')throw Error('unrecognized parser');
const ts=require(file);
if(ts.version!=='5.9.3')throw Error('wrong TS library');
const word=s=>typeof s==='string'&&/^[$_\p{L}][$\p{L}\p{N}_.]{0,83}$/u.test(s);
const mod=s=>typeof s==='string'&&/^[.@\p{L}$_][.\p{L}\p{N} _@/$-]{0,142}$/u.test(s);
function analyze({name,text}){
 const kind=/\.tsx$/i.test(name)?ts.ScriptKind.TSX:/\.jsx$/i.test(name)?ts.ScriptKind.JSX:/\.[mc]?ts$/i.test(name)?ts.ScriptKind.TS:ts.ScriptKind.JS;
 const source=ts.createSourceFile(name,text,ts.ScriptTarget.Latest,true,kind);
 const stats={defs:[],calls:[],deps:[],parseErrors:source.parseDiagnostics.length,partial:false};
 let visits=0;
 function add(kind,data){
  if(stats[kind].length>=512){stats.partial=true;return}
  stats[kind].push(data)
 }
 function line(n){return source.getLineAndCharacterOfPosition(n.getStart(source)).line+1}
 function symbol(n){
  if(!n)return '';
  if(ts.isIdentifier(n)||ts.isStringLiteralLike(n))return word(n.text)?n.text:'';
  if(ts.isPropertyAccessExpression(n)){const head=symbol(n.expression),tail=symbol(n.name);return head&&tail?head+'.'+tail:tail}
  return '';
 }
 const tracked=new Set();
 function def(n,k,x){
  if(!word(x))return;
  const row=line(n);const key=x+'#'+row;
  if(tracked.has(key))return;
  tracked.add(key);add('defs',[x,row,k])
 }
 function imported(n,x){
  if(x&&ts.isStringLiteralLike(x)&&mod(x.text))add('deps',[x.text,line(n)])
 }
 function visit(node,caller,depth){
  if(++visits>150000||depth>150){stats.partial=true;return}
  let scope=caller;
  if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node))imported(node,node.moduleSpecifier);
  if(ts.isImportEqualsDeclaration(node)&&ts.isExternalModuleReference(node.moduleReference))imported(node,node.moduleReference.expression);
  if(ts.isFunctionDeclaration(node)||ts.isClassDeclaration(node)||ts.isInterfaceDeclaration(node)||ts.isMethodDeclaration(node)||ts.isTypeAliasDeclaration(node)||ts.isEnumDeclaration(node)){
    const id=symbol(node.name);
    const k=ts.isClassDeclaration(node)?'class':ts.isInterfaceDeclaration(node)||ts.isTypeAliasDeclaration(node)?'type':ts.isEnumDeclaration(node)?'enum':ts.isMethodDeclaration(node)?'method':'function';
    def(node,k,id);if(id)scope=id;
  }
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)){
    const fn=node.initializer&&(ts.isArrowFunction(node.initializer)||ts.isFunctionExpression(node.initializer));
    const upper=node.parent?.parent?.parent;
    if(fn||upper&&ts.isSourceFile(upper))def(node,fn?'function':'value',node.name.text);
    if(fn)scope=node.name.text;
  }
  if(ts.isPropertyAssignment(node)&&(ts.isArrowFunction(node.initializer)||ts.isFunctionExpression(node.initializer))){
   const n=symbol(node.name);def(node,'method',n);if(n)scope=n;
  }
  if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken){
   const n=symbol(node.left);
   if(/^(?:module\.)?exports\./.test(n)){
    const id=n.replace(/^(?:module\.)?exports\./,'');
    def(node,'export',id);scope=id;
   }else if(n==='module.exports'&&(ts.isFunctionExpression(node.right)||ts.isArrowFunction(node.right))){
    scope=symbol(node.right.name)||'default';def(node,'export',scope)
   }
  }
  if(ts.isCallExpression(node)||ts.isNewExpression(node)){
   const n=symbol(node.expression);
   if(n==='require'||node.expression.kind===ts.SyntaxKind.ImportKeyword)imported(node,node.arguments?.[0]);
   else if(word(n))add('calls',[n,line(node),caller||'module']);
  }
  ts.forEachChild(node,child=>{visit(child,scope,depth+1)})
 }
 visit(source,'',0);
 return stats;
}
const req=JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(req.map(r=>analyze(r))));
