#!/usr/bin/env bash
set -euo pipefail
ip -4 -brief address | awk '$1!="lo" {split($3,a,"/"); print "http://" a[1] ":5000"}'
