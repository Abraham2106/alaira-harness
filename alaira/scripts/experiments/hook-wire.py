"""Synthetic hook fixture, with the same byte protocol as hook-wire.c."""
import re
import sys

line = sys.stdin.buffer.read(65)
fields = re.fullmatch(rb'([a-z0-9-]{1,31}) ([a-z0-9-]{1,31})\n', line)
if len(line) > 64 or not fields:
    print('invalid')
else:
    op, record = fields.groups()
    print('allow' if op == b'read' and record in (b'fixture-01', b'fixture-02') else 'deny')
