"""Synthetic lifecycle failures; never bind the fixed QA service port."""
import errno
import importlib.util
import json
from pathlib import Path
import pytest
from researchhub.sync import pc_cli

spec = importlib.util.spec_from_file_location('diagnostic_harness', Path(__file__).resolve().parents[1] / 'scripts/browser-network-qa-ci.py')
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)


def marker(stage='SOCKET_BIND', event='FAILED', **updates):
    row = dict(version=1, stage=stage, event=event, errno='EADDRINUSE', code='OS_ERROR', errorType='OSError')
    row.update(updates)
    return b'PC_QA_DIAGNOSTIC ' + json.dumps(row).encode() + b'\n'


def test_stage_preserves_original_exception_and_hides_private_text(capsys):
    error = OSError(errno.EADDRINUSE, 'PRIVATE_PATH_TOKEN')
    assert hasattr(pc_cli, 'diagnostic_stage')
    with pytest.raises(OSError) as caught:
        with pc_cli.diagnostic_stage('SOCKET_BIND'):
            raise error
    assert caught.value is error
    raw = capsys.readouterr().err
    assert 'PRIVATE' not in raw
    result = harness.safe_service_diagnostics(raw.encode())
    assert result['primaryFailure']['errno'] == 'EADDRINUSE'
    assert result['lastStage'] == 'SOCKET_BIND'


def test_parser_rejects_unknown_extra_duplicate_oversized_and_partial_lines():
    assert hasattr(harness, 'safe_service_diagnostics')
    bad = [marker(stage='PRIVATE'), marker(event='PRIVATE'), marker(errno='PRIVATE'), marker(code='PRIVATE'),
           marker(errorType='PRIVATE'), marker(version=True), marker(extra='PRIVATE'), marker()[:-1],
           b'x' + marker(), marker().replace(b'"version": 1', b'"version": 1, "version": 1'),
           marker().replace(b'{', b'{' + b' ' * 1024, 1)]
    for raw in bad:
        assert harness.safe_service_diagnostics(raw) == {'lastStage': None, 'primaryFailure': None, 'cleanupFailure': None}


def test_cleanup_never_overwrites_first_primary_and_exit_is_bounded():
    assert hasattr(harness, 'safe_service_diagnostics')
    result = harness.safe_service_diagnostics(marker() + marker('OWNER_CLEANUP', errno='EACCES') + marker('SERVER_RUN'))
    assert result['primaryFailure']['stage'] == 'SOCKET_BIND'
    assert result['cleanupFailure']['stage'] == 'OWNER_CLEANUP'
    assert harness.safe_service_exit(1) == {'exitCode': 1, 'signal': None}
    assert harness.safe_service_exit(-15) == {'exitCode': None, 'signal': 'SIGTERM'}
    for bad in ['PRIVATE', True, 999999, -999999]:
        assert harness.safe_service_exit(bad) == {'exitCode': 'UNKNOWN', 'signal': None}


def test_diagnostic_writer_failure_is_visible_and_original_error_stays_primary(monkeypatch):
    class Writer:
        def __init__(self): self.fail = False
        def write(self, value):
            if self.fail: raise OSError('PRIVATE_WRITER')
        def flush(self): pass
    writer = Writer()
    monkeypatch.setattr(pc_cli.sys, 'stderr', writer)
    primary = ValueError('PRIVATE_PRIMARY')
    with pytest.raises(ValueError) as caught:
        with pc_cli.diagnostic_stage('APP_INIT'):
            writer.fail = True
            raise primary
    assert caught.value is primary
    assert isinstance(caught.value.__cause__, OSError)
    with pytest.raises(OSError):
        with pc_cli.diagnostic_stage('APP_INIT'): pass


def test_service_failure_summary_is_bounded_and_keeps_private_log_hash():
    import hashlib
    assert hasattr(harness, 'service_failure_evidence')
    raw = b'PRIVATE_TOKEN_PATH\n' + marker()
    result = harness.service_failure_evidence('pc-start', 1, raw)
    assert result['privateLogSha256'] == hashlib.sha256(raw).hexdigest()
    assert result['exitCode'] == 1 and result['primaryFailure']['errno'] == 'EADDRINUSE'
    assert 'PRIVATE' not in json.dumps(result)


@pytest.mark.parametrize('failure_code,code', [('OWNED_SERVICE_EXITED',1),('OWNED_SERVICE_START_TIMEOUT',None),('SPAWN_ERROR',None)])
def test_service_failure_kind_stays_explicit(failure_code,code):
    assert 'failureCode' in harness.service_failure_evidence('pc-start',code,b'',failure_code)
    assert harness.service_failure_evidence('pc-start',code,b'',failure_code)['failureCode'] == failure_code


def test_main_bind_failure_is_classified_without_real_socket(tmp_path,monkeypatch,capsys):
    from unittest.mock import Mock
    sock=Mock();error=OSError(errno.EADDRINUSE,'PRIVATE_BIND')
    sock.bind.side_effect=error
    monkeypatch.setattr(pc_cli,'ROOT',tmp_path)
    monkeypatch.setattr(pc_cli.socket,'socket',lambda *args:sock)
    monkeypatch.setattr(pc_cli.sys,'argv',['pc_cli','start'])
    monkeypatch.setenv('HUB_SYNC_QA','1')
    with pytest.raises(OSError) as caught: pc_cli.main()
    assert caught.value is error
    result=harness.safe_service_diagnostics(capsys.readouterr().err.encode())
    assert result['primaryFailure']['stage']=='SOCKET_BIND'
    assert result['primaryFailure']['errno']=='EADDRINUSE'
    sock.listen.assert_not_called()


def test_main_app_failure_retains_primary_through_owner_cleanup(tmp_path,monkeypatch,capsys):
    from unittest.mock import Mock
    sock=Mock();error=ValueError('PRIVATE_APP')
    monkeypatch.setattr(pc_cli,'ROOT',tmp_path)
    monkeypatch.setattr(pc_cli.socket,'socket',lambda *args:sock)
    monkeypatch.setattr(pc_cli,'create_app',Mock(side_effect=error))
    monkeypatch.setattr(pc_cli.sys,'argv',['pc_cli','start'])
    monkeypatch.setenv('HUB_SYNC_QA','1')
    with pytest.raises(ValueError) as caught: pc_cli.main()
    assert caught.value is error
    result=harness.safe_service_diagnostics(capsys.readouterr().err.encode())
    assert result['primaryFailure']['stage']=='APP_INIT'
    assert result['lastStage']=='OWNER_CLEANUP' and result['cleanupFailure'] is None
    sock.close.assert_called_once()
    assert not (tmp_path/'storage/runtime/browser-sync-qa/pc/server-owner.json').exists()


@pytest.mark.parametrize('close_fails', [False, True])
def test_main_logging_failure_does_not_prevent_cleanup_or_lose_primary(tmp_path,monkeypatch,close_fails):
    from unittest.mock import Mock
    primary=ValueError('PRIVATE_APP')
    writer_error=OSError('PRIVATE_WRITER')
    cleanup_error=OSError('PRIVATE_CLOSE')
    class Writer:
        fail=False
        def write(self,value):
            if self.fail: raise writer_error
        def flush(self): pass
    writer=Writer();sock=Mock()
    if close_fails: sock.close.side_effect=cleanup_error
    def fail_app(**kwargs):
        writer.fail=True
        raise primary
    monkeypatch.setattr(pc_cli,'ROOT',tmp_path)
    monkeypatch.setattr(pc_cli.socket,'socket',lambda *args:sock)
    monkeypatch.setattr(pc_cli,'create_app',fail_app)
    monkeypatch.setattr(pc_cli.sys,'stderr',writer)
    monkeypatch.setattr(pc_cli.sys,'argv',['pc_cli','start'])
    monkeypatch.setenv('HUB_SYNC_QA','1')
    with pytest.raises(BaseException) as caught: pc_cli.main()
    def leaves(error):
        if isinstance(error,BaseExceptionGroup):
            return [item for child in error.exceptions for item in leaves(child)]
        return [error]
    retained=leaves(caught.value)
    assert primary in retained
    assert writer_error in retained
    sock.close.assert_called_once()
    if close_fails: assert cleanup_error in retained
    else: assert not (tmp_path/'storage/runtime/browser-sync-qa/pc/server-owner.json').exists()
