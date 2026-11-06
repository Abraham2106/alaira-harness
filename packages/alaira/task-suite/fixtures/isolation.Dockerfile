# Source must already be local; the resulting runtime has no inherited volumes or configuration.
ARG SOURCE=postgres:17-alpine
FROM ${SOURCE} AS source
FROM scratch
COPY --from=source /bin/busybox /bin/busybox
COPY --from=source /bin/busybox /bin/sh
COPY --from=source /lib/ld-musl-*.so.1 /lib/
COPY --from=source /lib/libc.musl-*.so.1 /lib/
RUN ["/bin/busybox", "--install", "-s", "/bin"]
USER 65534:65534
ENTRYPOINT ["/bin/sh"]
