# Skill betikleri ve ajan komutları için yalıtılmış çalıştırıcı. Ağsız ve verisiz çalışır (bkz. ../compose.yaml).
FROM python:3.12-slim-bookworm
COPY runner.py /runner.py
RUN chmod 0444 /runner.py && mkdir -p /soket /skill /work
# Kök yalnız SETUID/SETGID ile kalır; betikler yetkisiz kullanıcıyla çalışır. Grup 10001 = studio (soket erişimi).
USER 0:10001
CMD ["python3", "-I", "-B", "/runner.py"]
