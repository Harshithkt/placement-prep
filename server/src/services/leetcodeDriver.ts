export const LEET_TYPES = [
  'int',
  'long',
  'double',
  'bool',
  'string',
  'char',
  'void',
  'int[]',
  'long[]',
  'double[]',
  'bool[]',
  'string[]',
  'char[]',
  'int[][]',
  'string[][]',
  'char[][]',
  'ListNode',
  'TreeNode',
] as const;

export type LeetType = (typeof LEET_TYPES)[number];

export interface ParamSpec {
  name: string;
  type: Exclude<LeetType, 'void'>;
}

export interface FunctionSpec {
  methodName: string;
  params: ParamSpec[];
  returnType: LeetType;
  inPlace?: boolean;
  unordered?: boolean;
}

export function normalizeLeetType(raw: string): LeetType {
  const s = raw.trim().replace(/\s+/g, '');
  if ((LEET_TYPES as readonly string[]).includes(s)) return s as LeetType;
  const lower = s.toLowerCase();
  if (lower === 'integer' || lower === 'number') return 'int';
  if (lower === 'longlong' || lower === 'int64') return 'long';
  if (lower === 'float') return 'double';
  if (lower === 'boolean') return 'bool';
  if (lower === 'str') return 'string';
  if (lower === 'vector<int>' || lower === 'list[int]' || lower === 'number[]') return 'int[]';
  if (lower === 'vector<longlong>' || lower === 'vector<long>') return 'long[]';
  if (lower === 'vector<double>' || lower === 'list[float]') return 'double[]';
  if (lower === 'vector<bool>' || lower === 'list[bool]') return 'bool[]';
  if (lower === 'vector<string>' || lower === 'list[str]') return 'string[]';
  if (lower === 'vector<char>') return 'char[]';
  if (lower === 'vector<vector<int>>' || lower === 'list[list[int]]') return 'int[][]';
  if (lower === 'vector<vector<string>>' || lower === 'list[list[str]]') return 'string[][]';
  if (lower === 'vector<vector<char>>' || lower === 'list[list[char]]') return 'char[][]';
  if (lower === 'listnode*' || lower === 'listnode') return 'ListNode';
  if (lower === 'treenode*' || lower === 'treenode') return 'TreeNode';
  return 'int[]';
}

export function defaultFunctionSpec(title: string): FunctionSpec {
  const clean = title
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const camel =
    clean.length === 0
      ? 'solve'
      : clean
          .slice(0, 3)
          .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
          .join('');
  const methodName = /^[a-zA-Z_]/.test(camel) ? camel : `solve${camel}`;
  return {
    methodName,
    params: [{ name: 'nums', type: 'int[]' }],
    returnType: 'int',
  };
}

/* ==================== STARTER CODE GENERATORS (LeetCode-style Solution ONLY) ==================== */

function cppType(t: LeetType, asParam = false): string {
  switch (t) {
    case 'int': return 'int';
    case 'long': return 'long long';
    case 'double': return 'double';
    case 'bool': return 'bool';
    case 'char': return 'char';
    case 'void': return 'void';
    case 'string': return asParam ? 'string' : 'string';
    case 'int[]': return asParam ? 'vector<int>&' : 'vector<int>';
    case 'long[]': return asParam ? 'vector<long long>&' : 'vector<long long>';
    case 'double[]': return asParam ? 'vector<double>&' : 'vector<double>';
    case 'bool[]': return asParam ? 'vector<bool>&' : 'vector<bool>';
    case 'string[]': return asParam ? 'vector<string>&' : 'vector<string>';
    case 'char[]': return asParam ? 'vector<char>&' : 'vector<char>';
    case 'int[][]': return asParam ? 'vector<vector<int>>&' : 'vector<vector<int>>';
    case 'string[][]': return asParam ? 'vector<vector<string>>&' : 'vector<vector<string>>';
    case 'char[][]': return asParam ? 'vector<vector<char>>&' : 'vector<vector<char>>';
    case 'ListNode': return 'ListNode*';
    case 'TreeNode': return 'TreeNode*';
  }
}

function cppDefaultReturn(t: LeetType): string {
  switch (t) {
    case 'void': return '';
    case 'int':
    case 'long': return 'return 0;';
    case 'double': return 'return 0.0;';
    case 'bool': return 'return false;';
    case 'char': return "return ' ';";
    case 'string': return 'return "";';
    case 'ListNode':
    case 'TreeNode': return 'return nullptr;';
    default: return 'return {};';
  }
}

function pyType(t: LeetType): string {
  switch (t) {
    case 'int':
    case 'long': return 'int';
    case 'double': return 'float';
    case 'bool': return 'bool';
    case 'string':
    case 'char': return 'str';
    case 'void': return 'None';
    case 'int[]':
    case 'long[]': return 'List[int]';
    case 'double[]': return 'List[float]';
    case 'bool[]': return 'List[bool]';
    case 'string[]':
    case 'char[]': return 'List[str]';
    case 'int[][]': return 'List[List[int]]';
    case 'string[][]':
    case 'char[][]': return 'List[List[str]]';
    case 'ListNode': return 'Optional[ListNode]';
    case 'TreeNode': return 'Optional[TreeNode]';
  }
}

function javaType(t: LeetType): string {
  switch (t) {
    case 'int': return 'int';
    case 'long': return 'long';
    case 'double': return 'double';
    case 'bool': return 'boolean';
    case 'char': return 'char';
    case 'void': return 'void';
    case 'string': return 'String';
    case 'int[]': return 'int[]';
    case 'long[]': return 'long[]';
    case 'double[]': return 'double[]';
    case 'bool[]': return 'boolean[]';
    case 'string[]': return 'String[]';
    case 'char[]': return 'char[]';
    case 'int[][]': return 'int[][]';
    case 'string[][]': return 'String[][]';
    case 'char[][]': return 'char[][]';
    case 'ListNode': return 'ListNode';
    case 'TreeNode': return 'TreeNode';
  }
}

function javaDefaultReturn(t: LeetType): string {
  switch (t) {
    case 'void': return '';
    case 'int':
    case 'long': return 'return 0;';
    case 'double': return 'return 0.0;';
    case 'bool': return 'return false;';
    case 'char': return "return ' ';";
    case 'string': return 'return "";';
    case 'int[]': return 'return new int[0];';
    case 'long[]': return 'return new long[0];';
    case 'double[]': return 'return new double[0];';
    case 'bool[]': return 'return new boolean[0];';
    case 'string[]': return 'return new String[0];';
    case 'char[]': return 'return new char[0];';
    case 'int[][]': return 'return new int[0][0];';
    case 'string[][]': return 'return new String[0][0];';
    case 'char[][]': return 'return new char[0][0];';
    default: return 'return null;';
  }
}

function usesType(spec: FunctionSpec, t: LeetType): boolean {
  return spec.returnType === t || spec.params.some((p) => p.type === t);
}

export function generateLeetCodeStarters(spec: FunctionSpec): Record<'cpp' | 'python' | 'javascript' | 'java', string> {
  const hasList = usesType(spec, 'ListNode');
  const hasTree = usesType(spec, 'TreeNode');

  // C++
  const cppNotes: string[] = [];
  if (hasList) {
    cppNotes.push(
      `// Definition for singly-linked list:\n// struct ListNode { int val; ListNode *next; ListNode(int x) : val(x), next(nullptr) {} };`,
    );
  }
  if (hasTree) {
    cppNotes.push(
      `// Definition for a binary tree node:\n// struct TreeNode { int val; TreeNode *left; TreeNode *right; TreeNode(int x) : val(x), left(nullptr), right(nullptr) {} };`,
    );
  }
  const cppParams = spec.params.map((p) => `${cppType(p.type, true)} ${p.name}`).join(', ');
  const cppRetLine = cppDefaultReturn(spec.returnType);
  const cpp = `${cppNotes.length ? cppNotes.join('\n') + '\n\n' : ''}class Solution {
public:
    ${cppType(spec.returnType)} ${spec.methodName}(${cppParams}) {
        // Write your solution here
${cppRetLine ? `        ${cppRetLine}\n` : ''}    }
};
`;

  // Python
  const pyNotes: string[] = [];
  if (hasList) pyNotes.push(`# class ListNode:\n#     def __init__(self, val=0, next=None): self.val, self.next = val, next`);
  if (hasTree) pyNotes.push(`# class TreeNode:\n#     def __init__(self, val=0, left=None, right=None): self.val, self.left, self.right = val, left, right`);
  const pyParams = spec.params.map((p) => `${p.name}: ${pyType(p.type)}`).join(', ');
  const python = `${pyNotes.length ? pyNotes.join('\n') + '\n\n' : ''}class Solution:
    def ${spec.methodName}(self${pyParams ? `, ${pyParams}` : ''}) -> ${pyType(spec.returnType)}:
        # Write your solution here
        pass
`;

  // JavaScript
  const jsNotes: string[] = [];
  if (hasList) jsNotes.push(`// function ListNode(val, next) { this.val = val ?? 0; this.next = next ?? null; }`);
  if (hasTree) jsNotes.push(`// function TreeNode(val, left, right) { this.val = val ?? 0; this.left = left ?? null; this.right = right ?? null; }`);
  const jsParams = spec.params.map((p) => p.name).join(', ');
  const javascript = `${jsNotes.length ? jsNotes.join('\n') + '\n\n' : ''}/**
${spec.params.map((p) => ` * @param {${p.type}} ${p.name}`).join('\n')}
 * @return {${spec.returnType}}
 */
var ${spec.methodName} = function(${jsParams}) {
  // Write your solution here
};
`;

  // Java
  const javaParams = spec.params.map((p) => `${javaType(p.type)} ${p.name}`).join(', ');
  const javaRetLine = javaDefaultReturn(spec.returnType);
  const java = `class Solution {
    public ${javaType(spec.returnType)} ${spec.methodName}(${javaParams}) {
        // Write your solution here
${javaRetLine ? `        ${javaRetLine}\n` : ''}    }
}
`;

  return { cpp, python, javascript, java };
}

/* ==================== HIDDEN RUNTIME DRIVERS (read __input.json -> call Solution -> write __result.json) ==================== */

const CPP_JSON_RUNTIME = `
#include <bits/stdc++.h>
#include <fstream>
using namespace std;

struct ListNode {
    int val;
    ListNode *next;
    ListNode() : val(0), next(nullptr) {}
    ListNode(int x) : val(x), next(nullptr) {}
    ListNode(int x, ListNode *next) : val(x), next(next) {}
};

struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode() : val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
};

namespace _pd {
struct JVal {
    enum Type { Null, Bool, Num, Str, Arr, Obj } type = Null;
    bool b = false;
    double n = 0;
    long long i = 0;
    bool isInt = false;
    string s;
    vector<JVal> a;
    map<string, JVal> o;
};

struct Parser {
    const string& src;
    size_t pos = 0;
    void skip() { while (pos < src.size() && isspace((unsigned char)src[pos])) pos++; }
    JVal parse() {
        skip();
        if (pos >= src.size()) return JVal();
        char c = src[pos];
        if (c == 'n') { pos += 4; return JVal(); }
        if (c == 't') { pos += 4; JVal v; v.type = JVal::Bool; v.b = true; return v; }
        if (c == 'f') { pos += 5; JVal v; v.type = JVal::Bool; v.b = false; return v; }
        if (c == '"') { JVal v; v.type = JVal::Str; v.s = parseStr(); return v; }
        if (c == '[') {
            pos++; JVal v; v.type = JVal::Arr; skip();
            if (pos < src.size() && src[pos] == ']') { pos++; return v; }
            while (pos < src.size()) {
                v.a.push_back(parse()); skip();
                if (pos < src.size() && src[pos] == ',') { pos++; continue; }
                if (pos < src.size() && src[pos] == ']') { pos++; break; }
                break;
            }
            return v;
        }
        if (c == '{') {
            pos++; JVal v; v.type = JVal::Obj; skip();
            if (pos < src.size() && src[pos] == '}') { pos++; return v; }
            while (pos < src.size()) {
                skip(); string k = parseStr(); skip();
                if (pos < src.size() && src[pos] == ':') pos++;
                v.o[k] = parse(); skip();
                if (pos < src.size() && src[pos] == ',') { pos++; continue; }
                if (pos < src.size() && src[pos] == '}') { pos++; break; }
                break;
            }
            return v;
        }
        // number
        size_t start = pos;
        if (src[pos] == '-') pos++;
        while (pos < src.size() && isdigit((unsigned char)src[pos])) pos++;
        bool flt = false;
        if (pos < src.size() && src[pos] == '.') { flt = true; pos++; while (pos < src.size() && isdigit((unsigned char)src[pos])) pos++; }
        if (pos < src.size() && (src[pos] == 'e' || src[pos] == 'E')) {
            flt = true; pos++;
            if (pos < src.size() && (src[pos] == '+' || src[pos] == '-')) pos++;
            while (pos < src.size() && isdigit((unsigned char)src[pos])) pos++;
        }
        string num = src.substr(start, pos - start);
        JVal v; v.type = JVal::Num;
        v.n = stod(num);
        if (!flt) { v.isInt = true; v.i = stoll(num); } else { v.i = (long long)v.n; }
        return v;
    }
    string parseStr() {
        pos++; string out;
        while (pos < src.size() && src[pos] != '"') {
            if (src[pos] == '\\\\' && pos + 1 < src.size()) {
                pos++;
                switch (src[pos]) {
                    case 'n': out.push_back('\\n'); break;
                    case 'r': out.push_back('\\r'); break;
                    case 't': out.push_back('\\t'); break;
                    case '"': out.push_back('"'); break;
                    case '\\\\': out.push_back('\\\\'); break;
                    default: out.push_back(src[pos]); break;
                }
            } else out.push_back(src[pos]);
            pos++;
        }
        if (pos < src.size() && src[pos] == '"') pos++;
        return out;
    }
};

inline int as_int(const JVal& v) { return (int)(v.isInt ? v.i : (long long)llround(v.n)); }
inline long long as_long(const JVal& v) { return v.isInt ? v.i : (long long)llround(v.n); }
inline double as_double(const JVal& v) { return v.n; }
inline bool as_bool(const JVal& v) { return v.b; }
inline string as_string(const JVal& v) { return v.s; }
inline char as_char(const JVal& v) { return v.s.empty() ? '\\0' : v.s[0]; }
inline vector<int> as_int_arr(const JVal& v) { vector<int> r; for (auto& x : v.a) r.push_back(as_int(x)); return r; }
inline vector<long long> as_long_arr(const JVal& v) { vector<long long> r; for (auto& x : v.a) r.push_back(as_long(x)); return r; }
inline vector<double> as_double_arr(const JVal& v) { vector<double> r; for (auto& x : v.a) r.push_back(as_double(x)); return r; }
inline vector<bool> as_bool_arr(const JVal& v) { vector<bool> r; for (auto& x : v.a) r.push_back(as_bool(x)); return r; }
inline vector<string> as_string_arr(const JVal& v) { vector<string> r; for (auto& x : v.a) r.push_back(as_string(x)); return r; }
inline vector<char> as_char_arr(const JVal& v) { vector<char> r; for (auto& x : v.a) r.push_back(as_char(x)); return r; }
inline vector<vector<int>> as_int_2d(const JVal& v) { vector<vector<int>> r; for (auto& x : v.a) r.push_back(as_int_arr(x)); return r; }
inline vector<vector<string>> as_string_2d(const JVal& v) { vector<vector<string>> r; for (auto& x : v.a) r.push_back(as_string_arr(x)); return r; }
inline vector<vector<char>> as_char_2d(const JVal& v) { vector<vector<char>> r; for (auto& x : v.a) r.push_back(as_char_arr(x)); return r; }

inline ListNode* as_list(const JVal& v) {
    ListNode dummy(0); ListNode* cur = &dummy;
    for (auto& x : v.a) { cur->next = new ListNode(as_int(x)); cur = cur->next; }
    return dummy.next;
}
inline TreeNode* as_tree(const JVal& v) {
    if (v.a.empty() || v.a[0].type == JVal::Null) return nullptr;
    TreeNode* root = new TreeNode(as_int(v.a[0]));
    queue<TreeNode*> q; q.push(root);
    size_t i = 1;
    while (!q.empty() && i < v.a.size()) {
        TreeNode* cur = q.front(); q.pop();
        if (i < v.a.size() && v.a[i].type != JVal::Null) { cur->left = new TreeNode(as_int(v.a[i])); q.push(cur->left); }
        i++;
        if (i < v.a.size() && v.a[i].type != JVal::Null) { cur->right = new TreeNode(as_int(v.a[i])); q.push(cur->right); }
        i++;
    }
    return root;
}

inline string escStr(const string& s) {
    string o = "\\"";
    for (char c : s) {
        if (c == '"') o += "\\\\\\"";
        else if (c == '\\\\') o += "\\\\\\\\";
        else if (c == '\\n') o += "\\\\n";
        else if (c == '\\r') o += "\\\\r";
        else if (c == '\\t') o += "\\\\t";
        else o.push_back(c);
    }
    o.push_back('"');
    return o;
}
inline string toJson(int x) { return to_string(x); }
inline string toJson(long long x) { return to_string(x); }
inline string toJson(double x) { ostringstream ss; ss << setprecision(12) << x; return ss.str(); }
inline string toJson(bool x) { return x ? "true" : "false"; }
inline string toJson(char c) { return escStr(string(1, c)); }
inline string toJson(const string& s) { return escStr(s); }
template<typename T> inline string toJson(const vector<T>& v) {
    string o = "[";
    for (size_t i = 0; i < v.size(); i++) { if (i) o += ","; o += toJson(v[i]); }
    return o + "]";
}
inline string toJson(const vector<bool>& v) {
    string o = "[";
    for (size_t i = 0; i < v.size(); i++) { if (i) o += ","; o += v[i] ? "true" : "false"; }
    return o + "]";
}
inline string toJson(ListNode* head) {
    string o = "["; bool first = true; int guard = 0;
    while (head && guard++ < 100000) {
        if (!first) o += ",";
        first = false; o += to_string(head->val); head = head->next;
    }
    return o + "]";
}
inline string toJson(TreeNode* root) {
    if (!root) return "[]";
    vector<string> vals; queue<TreeNode*> q; q.push(root); int guard = 0;
    while (!q.empty() && guard++ < 100000) {
        TreeNode* cur = q.front(); q.pop();
        if (!cur) vals.push_back("null");
        else { vals.push_back(to_string(cur->val)); q.push(cur->left); q.push(cur->right); }
    }
    while (!vals.empty() && vals.back() == "null") vals.pop_back();
    string o = "[";
    for (size_t i = 0; i < vals.size(); i++) { if (i) o += ","; o += vals[i]; }
    return o + "]";
}
} // namespace _pd
`;

function cppConvFn(t: Exclude<LeetType, 'void'>): string {
  switch (t) {
    case 'int': return '_pd::as_int';
    case 'long': return '_pd::as_long';
    case 'double': return '_pd::as_double';
    case 'bool': return '_pd::as_bool';
    case 'string': return '_pd::as_string';
    case 'char': return '_pd::as_char';
    case 'int[]': return '_pd::as_int_arr';
    case 'long[]': return '_pd::as_long_arr';
    case 'double[]': return '_pd::as_double_arr';
    case 'bool[]': return '_pd::as_bool_arr';
    case 'string[]': return '_pd::as_string_arr';
    case 'char[]': return '_pd::as_char_arr';
    case 'int[][]': return '_pd::as_int_2d';
    case 'string[][]': return '_pd::as_string_2d';
    case 'char[][]': return '_pd::as_char_2d';
    case 'ListNode': return '_pd::as_list';
    case 'TreeNode': return '_pd::as_tree';
  }
}

export function buildCppHarness(userCode: string, spec: FunctionSpec): string {
  const argDecls = spec.params
    .map((p, i) => `    auto _arg${i} = ${cppConvFn(p.type)}(_args.a[${i}]);`)
    .join('\n');
  const argCall = spec.params.map((_, i) => `_arg${i}`).join(', ');
  const isVoid = spec.returnType === 'void';
  const invokeBlock = isVoid
    ? `    Solution _sol;\n    _sol.${spec.methodName}(${argCall});\n    string _res = ${spec.params.length > 0 ? '_pd::toJson(_arg0)' : '"null"'};`
    : `    Solution _sol;\n    auto _ret = _sol.${spec.methodName}(${argCall});\n    string _res = _pd::toJson(_ret);`;

  return `${CPP_JSON_RUNTIME}
// ---- User Solution ----
${userCode}
// ---- End User Solution ----

int main() {
    ifstream _fin("__input.json");
    stringstream _buf;
    _buf << _fin.rdbuf();
    string _raw = _buf.str();
    _pd::Parser _p{_raw};
    _pd::JVal _args = _p.parse();
${argDecls}
${invokeBlock}
    ofstream _fout("__result.json");
    _fout << _res;
    return 0;
}
`;
}

export function buildPythonHarness(userCode: string, spec: FunctionSpec): string {
  const paramTypes = JSON.stringify(spec.params.map((p) => p.type));
  return `import json, math, collections, heapq, bisect, itertools, functools, sys
from typing import List, Optional, Dict, Set, Tuple, Any
from collections import Counter, defaultdict, deque

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

def _pd_to_list(arr):
    dummy = ListNode(0)
    cur = dummy
    for x in (arr or []):
        cur.next = ListNode(x)
        cur = cur.next
    return dummy.next

def _pd_from_list(head):
    out = []
    guard = 0
    while head is not None and guard < 100000:
        out.append(head.val)
        head = head.next
        guard += 1
    return out

def _pd_to_tree(arr):
    if not arr or arr[0] is None:
        return None
    root = TreeNode(arr[0])
    q = deque([root])
    i = 1
    while q and i < len(arr):
        cur = q.popleft()
        if i < len(arr) and arr[i] is not None:
            cur.left = TreeNode(arr[i])
            q.append(cur.left)
        i += 1
        if i < len(arr) and arr[i] is not None:
            cur.right = TreeNode(arr[i])
            q.append(cur.right)
        i += 1
    return root

def _pd_from_tree(root):
    if root is None:
        return []
    out = []
    q = deque([root])
    guard = 0
    while q and guard < 100000:
        cur = q.popleft()
        guard += 1
        if cur is None:
            out.append(None)
        else:
            out.append(cur.val)
            q.append(cur.left)
            q.append(cur.right)
    while out and out[-1] is None:
        out.pop()
    return out

def _pd_decode(val, t):
    if t == "ListNode": return _pd_to_list(val)
    if t == "TreeNode": return _pd_to_tree(val)
    return val

def _pd_encode(val, t):
    if t == "ListNode": return _pd_from_list(val)
    if t == "TreeNode": return _pd_from_tree(val)
    return val

# ---- User Solution ----
${userCode}
# ---- End User Solution ----

if __name__ == "__main__":
    with open("__input.json", "r", encoding="utf-8") as _f:
        _raw_args = json.load(_f)
    _ptypes = ${paramTypes}
    _args = [_pd_decode(_raw_args[i], _ptypes[i]) for i in range(len(_ptypes))]
    _method = ${JSON.stringify(spec.methodName)}
    _ret_type = ${JSON.stringify(spec.returnType)}
    if "Solution" in globals() and hasattr(Solution, _method):
        _res = getattr(Solution(), _method)(*_args)
    elif _method in globals() and callable(globals()[_method]):
        _res = globals()[_method](*_args)
    else:
        raise RuntimeError(f"Could not find method '{_method}' on class Solution")
    if _ret_type == "void":
        _out = _pd_encode(_args[0], _ptypes[0]) if _args else None
    else:
        _out = _pd_encode(_res, _ret_type)
    with open("__result.json", "w", encoding="utf-8") as _f:
        json.dump(_out, _f)
`;
}

export function buildJsHarness(userCode: string, spec: FunctionSpec): string {
  const paramTypes = JSON.stringify(spec.params.map((p) => p.type));
  return `const _fs = require('node:fs');

function ListNode(val, next) {
  this.val = val === undefined ? 0 : val;
  this.next = next === undefined ? null : next;
}
function TreeNode(val, left, right) {
  this.val = val === undefined ? 0 : val;
  this.left = left === undefined ? null : left;
  this.right = right === undefined ? null : right;
}

function _pdToList(arr) {
  const dummy = new ListNode(0);
  let cur = dummy;
  for (const x of (arr || [])) { cur.next = new ListNode(x); cur = cur.next; }
  return dummy.next;
}
function _pdFromList(head) {
  const out = []; let guard = 0;
  while (head && guard++ < 100000) { out.push(head.val); head = head.next; }
  return out;
}
function _pdToTree(arr) {
  if (!arr || !arr.length || arr[0] === null) return null;
  const root = new TreeNode(arr[0]);
  const q = [root]; let i = 1;
  while (q.length && i < arr.length) {
    const cur = q.shift();
    if (i < arr.length && arr[i] !== null) { cur.left = new TreeNode(arr[i]); q.push(cur.left); }
    i++;
    if (i < arr.length && arr[i] !== null) { cur.right = new TreeNode(arr[i]); q.push(cur.right); }
    i++;
  }
  return root;
}
function _pdFromTree(root) {
  if (!root) return [];
  const out = []; const q = [root]; let guard = 0;
  while (q.length && guard++ < 100000) {
    const cur = q.shift();
    if (!cur) out.push(null);
    else { out.push(cur.val); q.push(cur.left, cur.right); }
  }
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
}
const _pdDecode = (v, t) => (t === 'ListNode' ? _pdToList(v) : t === 'TreeNode' ? _pdToTree(v) : v);
const _pdEncode = (v, t) => (t === 'ListNode' ? _pdFromList(v) : t === 'TreeNode' ? _pdFromTree(v) : v);

// ---- User Solution ----
${userCode}
// ---- End User Solution ----

const _rawArgs = JSON.parse(_fs.readFileSync('__input.json', 'utf8'));
const _ptypes = ${paramTypes};
const _args = _ptypes.map((t, i) => _pdDecode(_rawArgs[i], t));
const _retType = ${JSON.stringify(spec.returnType)};
let _fn;
if (typeof ${spec.methodName} === 'function') _fn = ${spec.methodName};
else if (typeof Solution === 'function' && typeof new Solution().${spec.methodName} === 'function') {
  const _inst = new Solution();
  _fn = _inst.${spec.methodName}.bind(_inst);
} else {
  throw new Error('Could not find function ${spec.methodName}');
}
const _res = _fn(..._args);
const _out = _retType === 'void'
  ? (_args.length ? _pdEncode(_args[0], _ptypes[0]) : null)
  : _pdEncode(_res, _retType);
_fs.writeFileSync('__result.json', JSON.stringify(_out ?? null));
`;
}

/* ==================== TEST INPUT PARSER & OUTPUT COMPARATOR ==================== */

/**
 * Parse a test case's `input` string into an ordered JSON array of argument values matching `spec.params`.
 * Supports:
 *  1) Named JSON object: `{"nums": [2,7,11,15], "target": 9}`
 *  2) LeetCode-style assignments (newline or comma separated): `nums = [2, 7, 11, 15]\ntarget = 9`
 *  3) Positional JSON array when >1 param: `[[2,7,11,15], 9]`
 *  4) Single JSON value when 1 param: `[2, 7, 11, 15]`
 */
export function parseLeetInputArgs(rawInput: string, spec: FunctionSpec): unknown[] {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    if (spec.params.length === 0) return [];
    throw new Error('Test input is empty');
  }

  // Try direct JSON parse first
  try {
    const parsed = JSON.parse(trimmed);
    if (spec.params.length === 1) {
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && spec.params[0].name in parsed) {
        return [parsed[spec.params[0].name]];
      }
      return [parsed];
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return spec.params.map((p) => {
        if (!(p.name in parsed)) throw new Error(`Missing parameter "${p.name}" in test input`);
        return parsed[p.name];
      });
    }
    if (Array.isArray(parsed) && parsed.length === spec.params.length) {
      return parsed;
    }
  } catch {
    // Fall through to LeetCode-style `name = value` / multi-line JSON parser
  }

  // Try LeetCode-style `param1 = <json>\nparam2 = <json>` or newline-separated JSON values
  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Check `name = value` format (single-line comma-separated or multi-line)
  const namedMap: Record<string, unknown> = {};
  let matchedNamed = 0;
  for (const line of lines) {
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const vStr = line.slice(eq + 1).trim().replace(/,$/, '');
      try {
        namedMap[k] = JSON.parse(vStr);
        matchedNamed++;
      } catch {
        // ignore
      }
    }
  }
  if (matchedNamed === spec.params.length) {
    return spec.params.map((p) => {
      if (!(p.name in namedMap)) throw new Error(`Missing parameter "${p.name}"`);
      return namedMap[p.name];
    });
  }

  // Try one JSON value per line
  if (lines.length === spec.params.length) {
    return lines.map((l) => JSON.parse(l));
  }

  throw new Error(
    `Could not parse test input. Expected JSON like ${JSON.stringify(
      Object.fromEntries(spec.params.map((p) => [p.name, samplePlaceholder(p.type)])),
    )}`,
  );
}

function samplePlaceholder(t: Exclude<LeetType, 'void'>): unknown {
  switch (t) {
    case 'int':
    case 'long': return 0;
    case 'double': return 0.0;
    case 'bool': return false;
    case 'string': return '';
    case 'char': return 'a';
    case 'int[][]': return [[1, 2]];
    case 'string[][]': return [['a']];
    case 'char[][]': return [['a']];
    default: return [1, 2, 3];
  }
}

function canonicalValue(val: unknown, unordered = false): unknown {
  if (typeof val === 'number') return Math.round(val * 1e6) / 1e6;
  if (Array.isArray(val)) {
    const mapped = val.map((v) => canonicalValue(v, false));
    if (unordered) {
      return [...mapped].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    return mapped;
  }
  return val;
}

export function compareLeetOutput(actualJson: string, expectedRaw: string, unordered = false): {
  passed: boolean;
  formattedActual: string;
} {
  let actualVal: unknown;
  try {
    actualVal = JSON.parse(actualJson);
  } catch {
    return { passed: false, formattedActual: actualJson.trim() };
  }
  const formattedActual = JSON.stringify(actualVal);
  const expTrim = expectedRaw.trim();
  if (!expTrim) return { passed: true, formattedActual };

  try {
    const expVal = JSON.parse(expTrim);
    const aNorm = JSON.stringify(canonicalValue(actualVal, unordered));
    const eNorm = JSON.stringify(canonicalValue(expVal, unordered));
    return { passed: aNorm === eNorm, formattedActual };
  } catch {
    return { passed: formattedActual === expTrim, formattedActual };
  }
}
