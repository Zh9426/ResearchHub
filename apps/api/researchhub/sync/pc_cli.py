"""Owned PC QA process only. Never terminate a PID found by port lookup."""
import argparse
import json
import os
import secrets
import socket
import re
import sys
import errno
from contextlib import contextmanager
from urllib.request import Request, urlopen
import uvicorn
from .pc_qa import ROOT,ORIGIN,create_app


@contextmanager
def diagnostic_stage(stage, failure_code=None, *, always_run=False):
    """Fixed metadata only. Diagnostic I/O must never replace lifecycle errors."""
    def emit(event, error=None):
        number = getattr(error, 'errno', None) if isinstance(error, OSError) else None
        symbol = {errno.EADDRINUSE:'EADDRINUSE', errno.EACCES:'EACCES',
                  errno.EADDRNOTAVAIL:'EADDRNOTAVAIL'}.get(number, 'OTHER' if number is not None else 'NONE')
        kind = type(error).__name__ if error is not None else 'NONE'
        if kind not in {'NONE','OSError','PermissionError','FileExistsError','FileNotFoundError',
                        'RuntimeError','ValueError','TypeError','SystemExit','KeyboardInterrupt'}:
            kind = 'OTHER'
        row = {'version':1, 'stage':stage, 'event':event, 'errno':symbol,
               'code': 'NONE' if error is None else failure_code or ('OS_ERROR' if isinstance(error,OSError) else 'OTHER'),
               'errorType':kind}
        print('PC_QA_DIAGNOSTIC '+json.dumps(row,separators=(',',':')),file=sys.stderr,flush=True)
    diagnostic_errors = []
    try:
        emit('ENTER')
    except BaseException as error:
        if not always_run: raise
        diagnostic_errors.append(error)
    try:
        yield
    except BaseException as error:
        try:
            emit('FAILED',error)
        except BaseException as diagnostic_error:
            if always_run:
                raise BaseExceptionGroup('PC_QA_CLEANUP_AND_DIAGNOSTIC_FAILED',
                                         [error, *diagnostic_errors, diagnostic_error]) from None
            raise error from diagnostic_error
        if diagnostic_errors:
            raise BaseExceptionGroup('PC_QA_CLEANUP_AND_DIAGNOSTIC_FAILED',
                                     [error, *diagnostic_errors]) from None
        raise
    else:
        try:
            emit('COMPLETE')
        except BaseException as error:
            if not always_run: raise
            diagnostic_errors.append(error)
        if diagnostic_errors:
            raise BaseExceptionGroup('PC_QA_CLEANUP_DIAGNOSTIC_FAILED',diagnostic_errors)

def node_path(runtime,name):
    if name is None:return runtime/'node'
    if (not re.fullmatch(r'[a-z][a-z0-9-]{0,47}',name)
            or re.fullmatch(r'(con|prn|aux|nul|com[0-9]|lpt[0-9])',name,re.I)):
        raise ValueError('INVALID_QA_NODE_NAME')
    result=(runtime/'nodes'/name).resolve()
    if not result.is_relative_to((runtime/'nodes').resolve()):raise ValueError('INVALID_QA_NODE_PATH')
    return result


def setup_selected_node(path,module,source_project=None):
    from .secure.transport_pg import client_engine
    from .pc_identity import setup_node
    from .pc_pairing import pin_node_bootstrap,make_transport
    engine=client_engine()
    try:
        node=setup_node(engine,path,module,source_project=source_project)
        pin_node_bootstrap(node)
        transport=make_transport(engine,node)
        try:
            hello=transport.request('POST','/v1/hello',{})
            if hello['sequence']!=0 or hello['manifest_digest']!=node.binding['trust']['manifest_head']:
                raise ValueError('EMPTY_RELAY_PIN_REQUIRED')
        finally:transport.close()
        print('PC_QA_BOOTSTRAP_PINNED_EMPTY')
    finally:engine.dispose()

def main():
    parser=argparse.ArgumentParser(description='SYNTHETIC QA ONLY PC node at 127.0.0.1:3315')
    parser.add_argument('action',choices=('start','stop','setup'))
    parser.add_argument('--module',choices=('generic','hdsp','ice-sonocuring'),default='generic')
    parser.add_argument('--node',help='Optional isolated synthetic node slug, within owned PC runtime only')
    parser.add_argument('--source-project',help='Explicit frozen SYNTHETIC 3A source project descriptor JSON')
    args=parser.parse_args()
    runtime=ROOT/'storage/runtime/browser-sync-qa/pc'
    selected_node=node_path(runtime,args.node)
    source_project=None
    if args.source_project:
        from pathlib import Path
        from packages.secure_wire.canonical import strict_loads
        from .pc_identity import validate_source_project
        raw=Path(args.source_project).read_bytes()
        if len(raw)>1024*1024:raise ValueError('SOURCE_PROJECT_TOO_LARGE')
        source_project=strict_loads(raw)
        source=validate_source_project(source_project)
        args.module=source['module_id']
        if args.node is None:raise ValueError('SOURCE_PROJECT_EXPLICIT_NODE_REQUIRED')
    if args.action=='setup':
        setup_selected_node(selected_node,args.module,source_project);return
    owner_file=runtime/'server-owner.json'
    if args.action=='stop':
        owner=json.loads(owner_file.read_text())
        if owner.get('origin')!=ORIGIN:raise RuntimeError('Refusing unowned origin')
        req=Request(ORIGIN+'/_qa_stop',data=b'{}',method='POST',headers={
            'Origin':ORIGIN,'Content-Type':'application/json','X-QA-Owner':owner['token']})
        with urlopen(req,timeout=5) as response:
            if response.status!=200:raise RuntimeError('Refusing unowned service')
        print('Owned PC QA stopping');return
    if os.environ.get('HUB_SYNC_QA')!='1':raise RuntimeError('Explicit HUB_SYNC_QA=1 required')
    with diagnostic_stage('OWNER_CHECK', 'OWNER_FILE_PRESENT'):
        if owner_file.exists():raise RuntimeError('Existing owner file; verify owned process before recovery')
    # Bind first: an occupied port fails without setup or process termination.
    with diagnostic_stage('SOCKET_CREATE'):
        sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
        if hasattr(socket,'SO_EXCLUSIVEADDRUSE'):sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
    with diagnostic_stage('SOCKET_BIND'):
        sock.bind(('127.0.0.1',3315))
    with diagnostic_stage('SOCKET_LISTEN'):
        sock.listen(128)
    with diagnostic_stage('OWNER_CREATE'):
        token=secrets.token_urlsafe(32);runtime.mkdir(parents=True,exist_ok=True)
    try:
        with diagnostic_stage('OWNER_CREATE'):
            with owner_file.open('x') as f:json.dump({'pid':os.getpid(),'token':token,'origin':ORIGIN},f)
        with diagnostic_stage('APP_INIT'):
            app=create_app(module_id=args.module,runtime=selected_node,source_project=source_project)
            app.state.stop_token=token
            server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=3315,access_log=False,log_level='info'))
        @app.post('/_qa_stop')
        def stop():
            print('PC_QA_STAGE stop_requested',flush=True)
            server.should_exit=True
            return {'status':'stopping'}
        print('PC_QA_READY '+ORIGIN,flush=True)
        with diagnostic_stage('SERVER_RUN'):
            server.run(sockets=[sock])
        print('PC_QA_STAGE server_run_returned',flush=True)
    finally:
        primary_error = sys.exception()
        try:
            with diagnostic_stage('OWNER_CLEANUP', always_run=True):
                sock.close()
                if owner_file.exists() and json.loads(owner_file.read_text()).get('token')==token:owner_file.unlink()
        except BaseException as cleanup_error:
            if primary_error is None: raise
            raise BaseExceptionGroup('PC_QA_PRIMARY_AND_CLEANUP_FAILED',
                                     [primary_error, cleanup_error]) from None

if __name__=='__main__':main()
