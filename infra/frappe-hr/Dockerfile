FROM frappe/erpnext:v15

USER root
COPY --chown=frappe:frappe ./bvodac_ng_hr /home/frappe/frappe-bench/apps/bvodac_ng_hr

USER frappe
WORKDIR /home/frappe/frappe-bench

# Install Frappe HR (hrms), Frappe LMS (lms), and custom BVODAC Nigeria HR app
RUN /home/frappe/frappe-bench/env/bin/pip install --no-cache-dir -e /home/frappe/frappe-bench/apps/bvodac_ng_hr && \
    bench get-app --branch version-15 hrms https://github.com/frappe/hrms.git && \
    bench get-app lms https://github.com/frappe/lms.git
