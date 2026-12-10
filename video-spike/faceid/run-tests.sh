#!/bin/sh
# NASH FaceID — roda todos os testes locais (sem GPU, sem rede, sem Colab).
#   sh run-tests.sh
set -e
cd "$(dirname "$0")"
echo "== testes JS (node --test) =="
node --test tests/faceid-validate.test.js tests/validate-workflows.test.js
echo
echo "== testes Python (unittest) =="
python3 -m unittest discover -s tests -p 'colab_helper_test.py' -v
echo
echo "TODOS OS TESTES PASSARAM."
