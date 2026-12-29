/* ==========================================================================
   EduPulse — Central API Controller
   Flask + MySQL Backend
   ========================================================================== */

window.EduPulseAPI = (function () {

    const isLocalHost = (
        typeof window !== 'undefined' &&
        (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')
    );

    const metaApi = (
        typeof document !== 'undefined' &&
        document.querySelector('meta[name="edupulse-api-base"]')
    );

    const DEFAULT_BASE = isLocalHost
        ? 'http://127.0.0.1:5000/api'
        : '/api';

    const API_BASE = (
        window.EDUPULSE_API_BASE ||
        (metaApi && metaApi.getAttribute('content')) ||
        DEFAULT_BASE
    ).replace(/\/$/, '');

    // =====================================================
    // COMMON REQUEST FUNCTION
    // =====================================================

    async function request(path, options = {}) {

        const url = path.startsWith('http')
            ? path
            : `${API_BASE}${path}`;

        const headers = new Headers(options.headers || {});

        const isFormData =
            typeof FormData !== 'undefined' &&
            options.body instanceof FormData;

        if (
            !isFormData &&
            options.body &&
            !headers.has('Content-Type')
        ) {
            headers.set('Content-Type', 'application/json');
        }

        let response;

        try {
            response = await fetch(url, {
                ...options,
                headers,
                credentials: 'include'
            });

        } catch (error) {
            const err = new Error(
                'Unable to connect to EduPulse backend. Please check the Flask server.'
            );

            err.status = 0;
            throw err;
        }

        let data = null;

        const contentType =
            response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
            data = await response.json();
        } else {
            const responseText = await response.text();
            data = { message: responseText };
        }

        if (!response.ok) {
            const err = new Error(
                (data && (data.message || data.error)) ||
                `Request failed (${response.status})`
            );

            err.status = response.status;
            err.payload = data;

            throw err;
        }

        return data;
    }

    // =====================================================
    // QUERY STRING HELPER
    // =====================================================

    function buildQuery(params = {}) {

        const query = new URLSearchParams();

        Object.entries(params).forEach(([key, value]) => {

            if (
                value !== undefined &&
                value !== null &&
                value !== '' &&
                value !== 'all'
            ) {
                query.set(key, value);
            }

        });

        const result = query.toString();

        return result ? `?${result}` : '';
    }

    // =====================================================
    // API METHODS
    // =====================================================

    return {

        baseUrl: API_BASE,

        // -------------------------------------------------
        // GENERAL REQUESTS
        // -------------------------------------------------

        get: (path) =>
            request(path, {
                method: 'GET'
            }),

        post: (path, body) =>
            request(path, {
                method: 'POST',
                body:
                    typeof FormData !== 'undefined' &&
                    body instanceof FormData
                        ? body
                        : JSON.stringify(body || {})
            }),

        put: (path, body) =>
            request(path, {
                method: 'PUT',
                body: JSON.stringify(body || {})
            }),

        patch: (path, body) =>
            request(path, {
                method: 'PATCH',
                body: JSON.stringify(body || {})
            }),

        delete: (path) =>
            request(path, {
                method: 'DELETE'
            }),

        // -------------------------------------------------
        // AUTHENTICATION
        // -------------------------------------------------

        login: (payload) =>
            request('/auth/login', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        register: (payload) =>
            request('/auth/register', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        logout: () =>
            request('/auth/logout', {
                method: 'POST'
            }),

        me: () =>
            request('/auth/me', {
                method: 'GET'
            }),

        // -------------------------------------------------
        // STUDENTS
        // -------------------------------------------------

        listStudents: (params = {}) =>
            request(`/students${buildQuery(params)}`, {
                method: 'GET'
            }),

        createStudent: (payload) =>
            request('/students', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        updateStudent: (id, payload) =>
            request(`/students/${id}`, {
                method: 'PUT',
                body: JSON.stringify(payload)
            }),

        deleteStudent: (id) =>
            request(`/students/${id}`, {
                method: 'DELETE'
            }),

        // -------------------------------------------------
        // CLASSROOMS
        // -------------------------------------------------

        listClassrooms: () =>
            request('/classrooms', {
                method: 'GET'
            }),

        createClassroom: (payload) =>
            request('/classrooms', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        updateClassroom: (id, payload) =>
            request(`/classrooms/${id}`, {
                method: 'PUT',
                body: JSON.stringify(payload)
            }),

        deleteClassroom: (id) =>
            request(`/classrooms/${id}`, {
                method: 'DELETE'
            }),

        // -------------------------------------------------
        // MONITORING SESSIONS
        // -------------------------------------------------

        listSessions: (params = {}) =>
            request(`/monitoring/sessions${buildQuery(params)}`, {
                method: 'GET'
            }),

        createSession: (payload) =>
            request('/monitoring/sessions', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        startSession: (id) =>
            request(`/monitoring/sessions/${id}/start`, {
                method: 'POST'
            }),

        stopSession: (id) =>
            request(`/monitoring/sessions/${id}/stop`, {
                method: 'POST'
            }),

        // -------------------------------------------------
        // ENGAGEMENT RECORDS
        // -------------------------------------------------

        listEngagementRecords: (params = {}) =>
            request(`/engagement/records${buildQuery(params)}`, {
                method: 'GET'
            }),

        // Backward-compatible alias
        listEngagement: (params = {}) =>
            request(`/engagement/records${buildQuery(params)}`, {
                method: 'GET'
            }),

        createEngagementRecord: (payload) =>
            request('/engagement/records', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        // -------------------------------------------------
        // MACHINE LEARNING
        // -------------------------------------------------

        getMlStatus: () =>
            request('/ml/status', {
                method: 'GET'
            }),

        analyzeFrame: (formData) =>
            request('/ml/analyze-frame', {
                method: 'POST',
                body: formData
            }),

        // -------------------------------------------------
        // ANALYTICS
        // -------------------------------------------------

        getAnalyticsOverview: (course = 'all') =>
            request(
                `/analytics/overview${buildQuery({ course })}`,
                {
                    method: 'GET'
                }
            ),

        // -------------------------------------------------
        // REPORTS
        // -------------------------------------------------

        listReports: () =>
            request('/reports', {
                method: 'GET'
            }),

        saveReport: (payload) =>
            request('/reports', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        getReport: (id) =>
            request(`/reports/${id}`, {
                method: 'GET'
            }),

        deleteReport: (id) =>
            request(`/reports/${id}`, {
                method: 'DELETE'
            }),

        // -------------------------------------------------
        // STUDENT AUTHENTICATION
        // -------------------------------------------------

        studentActivate: (payload) =>
            request('/student/auth/activate', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        studentLogin: (payload) =>
            request('/student/auth/login', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        studentLogout: () =>
            request('/student/auth/logout', {
                method: 'POST'
            }),

        studentMe: () =>
            request('/student/auth/me', {
                method: 'GET'
            }),

        // -------------------------------------------------
        // LIVE POLLING (TEACHER + STUDENT)
        // -------------------------------------------------

        listPolls: (params = {}) =>
            request(`/polls${buildQuery(params)}`, {
                method: 'GET'
            }),

        getPoll: (id) =>
            request(`/polls/${id}`, {
                method: 'GET'
            }),

        createPoll: (payload) =>
            request('/polls', {
                method: 'POST',
                body: JSON.stringify(payload)
            }),

        launchPoll: (id) =>
            request(`/polls/${id}/launch`, {
                method: 'POST'
            }),

        closePoll: (id) =>
            request(`/polls/${id}/close`, {
                method: 'POST'
            }),

        deletePoll: (id) =>
            request(`/polls/${id}`, {
                method: 'DELETE'
            }),

        listStudentPolls: () =>
            request('/student/polls', {
                method: 'GET'
            }),

        respondToPoll: (pollId, optionId) =>
            request(`/student/polls/${pollId}/respond`, {
                method: 'POST',
                body: JSON.stringify({ option_id: optionId })
            })

    };

})();