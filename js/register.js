
/* ==========================================================================
   EduPulse — Reports Page Controller
   Flask + MySQL Persistent Report Management
   Course-aware and date-aware report generation
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async function () {

    const App = window.EduPulseApp;
    const API = window.EduPulseAPI;

    if (!App || !API) {
        console.error('EduPulse App or API is not loaded.');
        return;
    }

    App.initShell('reports');

    const user = await App.requireAuth();
    if (!user) return;

    const repCourseSelect = document.getElementById('repCourse');
    const filterCat = document.getElementById('repFilterCat');
    const tableBody = document.getElementById('reportsTableBody');
    const builderForm = document.getElementById('reportBuilderForm');
    const previewModal = document.getElementById('reportPreviewModal');

    const previewTitle = document.getElementById('previewRepTitle');
    const previewMeta = document.getElementById('previewRepMeta');
    const previewBody = document.getElementById('previewRepBody');

    const closePreviewBtn = document.getElementById('closePreviewModal');
    const downloadCsvBtn = document.getElementById('previewDownloadCsv');
    const previewPrintBtn = document.getElementById('previewPrintBtn');
    const printReportsBtn = document.getElementById('printReportsBtn');

    if (!repCourseSelect || !filterCat || !tableBody ||
        !builderForm || !previewModal) {
        console.error('Required Reports page elements are missing.');
        return;
    }

    let overview = {};
    let students = [];
    let classrooms = [];
    let sessions = [];
    let engagementRecords = [];
    let reports = [];
    let currentReport = null;

    // --------------------------------------------------
    // HELPERS
    // --------------------------------------------------

    function extractArray(result, possibleKeys) {

        if (Array.isArray(result)) return result;

        if (!result || typeof result !== 'object') return [];

        for (const key of possibleKeys) {
            if (Array.isArray(result[key])) {
                return result[key];
            }
        }

        return [];
    }

    function parseReportData(value) {

        if (typeof value === 'string') {
            try {
                return JSON.parse(value);
            } catch (error) {
                console.error('Report data parsing failed:', error);
                return {};
            }
        }

        return value && typeof value === 'object' ? value : {};
    }

    function escapeHTML(value) {

        return String(value == null ? '' : value)
            .replace(/[&<>"']/g, function (char) {

                const entities = {
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;'
                };

                return entities[char];
            });
    }

    function showMessage(message, type) {

        if (typeof App.showToast === 'function') {
            App.showToast(message, type || 'info');
        } else {
            alert(message);
        }
    }

    function getReportTitle(report) {
        return report.report_title || report.title || 'Untitled Report';
    }

    function getReportCode(report) {
        return report.report_code || report.code || '';
    }

    function getReportMetric(report) {
        return Number(report.aggregate_metric || 0).toFixed(2);
    }

    function getClassroomId(item) {

        const value = item.classroom_id ??
            item.classroomId ??
            item.room_id;

        return value == null ? null : Number(value);
    }

    function getSessionId(record) {

        const value = record.session_id ??
            record.monitoring_session_id;

        return value == null ? null : Number(value);
    }

    function getTimestamp(item) {

        const fields = [
            'recorded_at',
            'started_at',
            'session_date',
            'created_at',
            'date',
            'start_time',
            'timestamp'
        ];

        for (const field of fields) {

            if (item[field]) {
                const timestamp = new Date(item[field]);

                if (!Number.isNaN(timestamp.getTime())) {
                    return timestamp;
                }
            }
        }

        return null;
    }

    function getAverage(records, field) {

        const validRecords = records.filter(function (record) {

            return record[field] !== null &&
                record[field] !== undefined &&
                record[field] !== '' &&
                Number.isFinite(Number(record[field]));
        });

        if (validRecords.length === 0) return 0;

        const total = validRecords.reduce(function (sum, record) {
            return sum + Number(record[field]);
        }, 0);

        return Number((total / validRecords.length).toFixed(2));
    }

    function getCourseName(classroom) {

        return classroom.course_name ||
            classroom.name ||
            classroom.course_code ||
            'Unnamed Classroom';
    }

    function getSelectedClassroom() {

        const selectedId = repCourseSelect.value;

        if (selectedId === 'all') return null;

        return classrooms.find(function (classroom) {
            return String(classroom.id) === String(selectedId);
        }) || null;
    }

    // --------------------------------------------------
    // DATE FILTERING
    // --------------------------------------------------

    function getDateBounds(range) {

        const now = new Date();

        const end = new Date(now);
        end.setHours(23, 59, 59, 999);

        let start = new Date(now);

        if (range === 'Last 7 Days') {

            start.setDate(start.getDate() - 6);
            start.setHours(0, 0, 0, 0);

        } else if (range === 'Last 30 Days') {

            start.setDate(start.getDate() - 29);
            start.setHours(0, 0, 0, 0);

        } else if (range === 'Fall Semester 2026') {

            start = new Date(2026, 8, 1, 0, 0, 0, 0);

            end.setTime(
                new Date(2026, 11, 31, 23, 59, 59, 999).getTime()
            );
        }

        return { start, end };
    }

    function isWithinDateRange(item, bounds, fallbackDate) {

        let timestamp = getTimestamp(item);

        if (!timestamp && fallbackDate) {
            timestamp = fallbackDate;
        }

        // Do not include records whose dates cannot be verified.
        if (!timestamp) return false;

        return timestamp >= bounds.start &&
            timestamp <= bounds.end;
    }

    // --------------------------------------------------
    // LOAD DATA
    // --------------------------------------------------

    async function loadData() {

        try {

            const results = await Promise.all([

                API.getAnalyticsOverview('all'),

                API.listStudents(),

                API.listClassrooms(),

                API.listSessions({ limit: 1000 }),

                API.listEngagementRecords({ limit: 1000 })

            ]);

            overview = results[0] || {};

            students = extractArray(results[1], [
                'students', 'data', 'items'
            ]);

            classrooms = extractArray(results[2], [
                'classrooms', 'data', 'items'
            ]);

            sessions = extractArray(results[3], [
                'sessions', 'data', 'items'
            ]);

            engagementRecords = extractArray(results[4], [
                'engagement_records',
                'records',
                'engagement',
                'data',
                'items'
            ]);

            console.log('Reports data loaded:', {
                students: students.length,
                classrooms: classrooms.length,
                sessions: sessions.length,
                engagementRecords: engagementRecords.length
            });

            populateCourses();

            await loadSavedReports();

        } catch (error) {

            console.error('Unable to load report data:', error);

            showMessage(
                'Unable to load report data. Check the backend server.',
                'error'
            );
        }
    }

    // --------------------------------------------------
    // COURSE DROPDOWN
    // --------------------------------------------------

    function populateCourses() {

        repCourseSelect.innerHTML =
            '<option value="all">All Courses</option>';

        classrooms.forEach(function (classroom) {

            const option = document.createElement('option');

            option.value = String(classroom.id);

            option.textContent =
                getCourseName(classroom) +
                (classroom.course_code
                    ? ' (' + classroom.course_code + ')'
                    : '');

            repCourseSelect.appendChild(option);
        });
    }

    // --------------------------------------------------
    // FILTER REPORT DATA
    // --------------------------------------------------

    function filterReportData(course, dateRange) {

        const selectedClassroom = course === 'all'
            ? null
            : classrooms.find(function (classroom) {
                return String(classroom.id) === String(course);
            });

        if (course !== 'all' && !selectedClassroom) {
            throw new Error('Selected classroom could not be found.');
        }

        const bounds = getDateBounds(dateRange);

        // Step 1: Filter sessions by classroom.
        let filteredSessions = sessions.filter(function (session) {

            if (!selectedClassroom) return true;

            return getClassroomId(session) ===
                Number(selectedClassroom.id);
        });

        // Step 2: Apply date range to sessions.
        filteredSessions = filteredSessions.filter(function (session) {
            return isWithinDateRange(session, bounds);
        });

        const validSessionIds = new Set(
            filteredSessions.map(function (session) {
                return Number(session.id ?? session.session_id);
            })
        );

        // Step 3: Filter records through their session relationship.
        const filteredRecords = engagementRecords.filter(function (record) {

            const sessionId = getSessionId(record);

            if (sessionId === null) return false;

            if (!validSessionIds.has(sessionId)) return false;

            const session = filteredSessions.find(function (item) {
                return Number(item.id ?? item.session_id) === sessionId;
            });

            const sessionTimestamp = session
                ? getTimestamp(session)
                : null;

            return isWithinDateRange(
                record,
                bounds,
                sessionTimestamp
            );
        });

        // Step 4: Filter students by classroom.
        const filteredStudents = selectedClassroom

            ? students.filter(function (student) {
                return getClassroomId(student) ===
                    Number(selectedClassroom.id);
            })

            : students;

        return {
            classroom: selectedClassroom,
            students: filteredStudents,
            sessions: filteredSessions,
            records: filteredRecords
        };
    }

    // --------------------------------------------------
    // LOAD SAVED REPORTS
    // --------------------------------------------------

    async function loadSavedReports() {

        try {

            const result = await API.listReports();

            reports = extractArray(result, [
                'reports', 'data', 'items'
            ]);

            renderReportsTable();

        } catch (error) {

            console.error('Unable to load saved reports:', error);

            reports = [];

            renderReportsTable();
        }
    }

    // --------------------------------------------------
    // RENDER REPORT TABLE
    // --------------------------------------------------

    function renderReportsTable() {

        const selectedCategory = filterCat.value || 'all';

        const filteredReports = reports.filter(function (report) {

            if (selectedCategory === 'all') return true;

            return String(report.report_type || '').toLowerCase() ===
                selectedCategory.toLowerCase();
        });

        if (filteredReports.length === 0) {

            tableBody.innerHTML =
                '<tr><td colspan="6" class="text-center">No reports available.</td></tr>';

            return;
        }

        tableBody.innerHTML = '';

        filteredReports.forEach(function (report) {

            const row = document.createElement('tr');

            row.innerHTML =

                '<td>' + escapeHTML(getReportCode(report)) + '</td>' +

                '<td>' + escapeHTML(getReportTitle(report)) + '</td>' +

                '<td>' + escapeHTML(report.report_type || 'General') + '</td>' +

                '<td>' + escapeHTML(report.course_scope || 'All Courses') + '</td>' +

                '<td>' + getReportMetric(report) + '</td>' +

                '<td>' +
                    '<button type="button" class="btn-view-report" data-id="' +
                    Number(report.id) + '">View</button> ' +

                    '<button type="button" class="btn-delete-report" data-id="' +
                    Number(report.id) + '">Delete</button>' +
                '</td>';

            tableBody.appendChild(row);
        });
    }

    // --------------------------------------------------
    // GENERATE REPORT
    // --------------------------------------------------

    async function generateReport(event) {

        event.preventDefault();

        const templateElement = document.getElementById('repTemplate');
        const dateElement = document.getElementById('repDateRange');

        const reportType = templateElement
            ? templateElement.value
            : 'General';

        const dateRange = dateElement
            ? dateElement.value
            : 'Last 7 Days';

        const selectedCourse = repCourseSelect.value || 'all';

        try {

            const filtered = filterReportData(
                selectedCourse,
                dateRange
            );

            const averageAttention = getAverage(
                filtered.records,
                'attention_score'
            );

            const averageParticipation = getAverage(
                filtered.records,
                'participation_score'
            );

            const courseName = filtered.classroom
                ? getCourseName(filtered.classroom)
                : 'All Courses';

            const reportCode = 'EDU-' + Date.now();

            const reportTitle =
                reportType + ' Report - ' + courseName;

            const reportData = {

                report_title: reportTitle,
                report_type: reportType,
                course_scope: courseName,
                course_id: filtered.classroom
                    ? filtered.classroom.id
                    : null,

                date_range: dateRange,

                total_students: filtered.students.length,

                total_sessions: filtered.sessions.length,

                total_engagement_records: filtered.records.length,

                average_engagement_score: averageAttention,

                average_attention_score: averageAttention,

                average_participation_score: averageParticipation,

                analytics_overview: overview,

                students: filtered.students,

                sessions: filtered.sessions,

                engagement_records: filtered.records
            };

            const payload = {

                report_code: reportCode,

                report_title: reportTitle,

                report_type: reportType,

                course_scope: courseName,

                date_range: dateRange,

                aggregate_metric: averageAttention,

                report_data: reportData
            };

            console.log('Filtered report data:', {
                course: courseName,
                dateRange: dateRange,
                students: filtered.students.length,
                sessions: filtered.sessions.length,
                records: filtered.records.length,
                averageAttention: averageAttention,
                averageParticipation: averageParticipation
            });

            const result = await API.saveReport(payload);

            if (result && result.error) {
                throw new Error(result.error);
            }

            showMessage(
                'Report generated and saved successfully!',
                'success'
            );

            currentReport = payload;

            openPreview(payload);

            await loadSavedReports();

        } catch (error) {

            console.error('Report generation failed:', error);

            showMessage(
                error.message || 'Unable to generate report.',
                'error'
            );
        }
    }

    // --------------------------------------------------
    // REPORT PREVIEW
    // --------------------------------------------------

    function openPreview(report) {

        currentReport = report;

        const data = parseReportData(report.report_data);

        previewTitle.textContent = getReportTitle(report);

        previewMeta.textContent =
            'Report Code: ' + getReportCode(report);

        previewBody.innerHTML =

            '<p><strong>Report Type:</strong> ' +
            escapeHTML(report.report_type || 'General') + '</p>' +

            '<p><strong>Course:</strong> ' +
            escapeHTML(report.course_scope || 'All Courses') + '</p>' +

            '<p><strong>Date Range:</strong> ' +
            escapeHTML(report.date_range || 'All Time') + '</p>' +

            '<hr>' +

            '<h3>Report Summary</h3>' +

            '<p>Total Students: ' +
            escapeHTML(data.total_students ?? 0) + '</p>' +

            '<p>Total Sessions: ' +
            escapeHTML(data.total_sessions ?? 0) + '</p>' +

            '<p>Total Engagement Records: ' +
            escapeHTML(data.total_engagement_records ?? 0) + '</p>' +

            '<p>Average Attention Score: ' +
            escapeHTML(data.average_attention_score ?? 0) + '%</p>' +

            '<p>Average Participation Score: ' +
            escapeHTML(data.average_participation_score ?? 0) + '%</p>';

        previewModal.style.display = 'block';
    }

    // --------------------------------------------------
    // VIEW SAVED REPORT
    // --------------------------------------------------

    async function viewReport(reportId) {

        try {

            const result = await API.getReport(reportId);

            const report = result.report || result;

            report.report_data = parseReportData(report.report_data);

            openPreview(report);

        } catch (error) {

            console.error('Unable to open report:', error);

            showMessage('Unable to open this report.', 'error');
        }
    }

    // --------------------------------------------------
    // DELETE REPORT
    // --------------------------------------------------

    async function deleteReport(reportId) {

        const confirmed = confirm(
            'Are you sure you want to delete this report?'
        );

        if (!confirmed) return;

        try {

            await API.deleteReport(reportId);

            showMessage('Report deleted successfully.', 'success');

            await loadSavedReports();

        } catch (error) {

            console.error('Unable to delete report:', error);

            showMessage('Unable to delete report.', 'error');
        }
    }

    // --------------------------------------------------
    // EXPORT CSV
    // --------------------------------------------------

    function exportReportCsv() {

        if (!currentReport) {

            showMessage(
                'Please generate or open a report first.',
                'warning'
            );

            return;
        }

        const data = parseReportData(currentReport.report_data);

        const rows = [

            ['Report Title', currentReport.report_title],

            ['Report Code', currentReport.report_code],

            ['Report Type', currentReport.report_type],

            ['Course', currentReport.course_scope],

            ['Date Range', currentReport.date_range],

            ['Total Students', data.total_students ?? 0],

            ['Total Sessions', data.total_sessions ?? 0],

            ['Total Engagement Records', data.total_engagement_records ?? 0],

            ['Average Attention Score', data.average_attention_score ?? 0],

            ['Average Participation Score', data.average_participation_score ?? 0]
        ];

        const csv = rows.map(function (row) {

            return row.map(function (value) {

                return '"' +
                    String(value == null ? '' : value).replace(/"/g, '""') +
                    '"';

            }).join(',');

        }).join('\r\n');

        const blob = new Blob(
            ['\uFEFF' + csv],
            { type: 'text/csv;charset=utf-8;' }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');

        link.href = url;

        link.download =
            (currentReport.report_code || 'edupulse-report') + '.csv';

        document.body.appendChild(link);

        link.click();

        document.body.removeChild(link);

        URL.revokeObjectURL(url);

        showMessage('CSV report downloaded successfully!', 'success');
    }

    // --------------------------------------------------
    // EVENT LISTENERS
    // --------------------------------------------------

    builderForm.addEventListener('submit', generateReport);

    filterCat.addEventListener('change', renderReportsTable);

    tableBody.addEventListener('click', function (event) {

        const viewButton = event.target.closest('.btn-view-report');

        const deleteButton = event.target.closest('.btn-delete-report');

        if (viewButton) {
            viewReport(viewButton.dataset.id);
        }

        if (deleteButton) {
            deleteReport(deleteButton.dataset.id);
        }
    });

    if (closePreviewBtn) {

        closePreviewBtn.addEventListener('click', function () {
            previewModal.style.display = 'none';
        });
    }

    if (downloadCsvBtn) {
        downloadCsvBtn.addEventListener('click', exportReportCsv);
    }

    if (previewPrintBtn) {
        previewPrintBtn.addEventListener('click', function () {
            window.print();
        });
    }

    if (printReportsBtn) {
        printReportsBtn.addEventListener('click', function () {
            window.print();
        });
    }

    // --------------------------------------------------
    // START
    // --------------------------------------------------

    await loadData();

});
