package controller

import (
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newImageStudioTestContext(t *testing.T, method, target string, body io.Reader, userID int) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(method, target, body)
	c.Set("id", userID)
	return c, recorder
}

func decodeImageStudioResponse(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var payload map[string]any
	require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
	return payload
}

func TestBuildImageStudioPayloadValidatesAndScopesTaskID(t *testing.T) {
	payload, err := buildImageStudioPayload(42, "  a red apple  ", "", 0, "auto", "")
	require.NoError(t, err)
	assert.Equal(t, "a red apple", payload["prompt"])
	assert.Equal(t, imageStudioDefaultModel, payload["model"])
	assert.Equal(t, 1, payload["n"])
	assert.Equal(t, imageStudioDefaultQuality, payload["quality"])
	assert.NotContains(t, payload, "size")
	taskID, ok := payload["client_task_id"].(string)
	require.True(t, ok)
	assert.True(t, imageStudioTaskOwnedBy(taskID, 42))
	assert.False(t, imageStudioTaskOwnedBy(taskID, 7))

	_, err = buildImageStudioPayload(42, "   ", "", 1, "", "")
	assert.EqualError(t, err, "Prompt is required")

	_, err = buildImageStudioPayload(42, "cat", "gpt-5.6", 1, "", "")
	assert.EqualError(t, err, "Unsupported image model")

	_, err = buildImageStudioPayload(42, "cat", "gpt-image-2", 5, "", "")
	assert.EqualError(t, err, "Image count must be between 1 and 4")

	_, err = buildImageStudioPayload(42, "cat", "gpt-image-2", 1, "999x999", "")
	assert.EqualError(t, err, "Unsupported image size")

	_, err = buildImageStudioPayload(42, "cat", "gpt-image-2", 1, "", "ultra")
	assert.EqualError(t, err, "Unsupported image quality")
}

func TestCreateImageStudioGenerationTaskForwardsOwnedRequest(t *testing.T) {
	var gotPath, gotAuth, gotContentType string
	var gotBody map[string]any
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		gotContentType = r.Header.Get("Content-Type")
		require.NoError(t, common.DecodeJson(r.Body, &gotBody))
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"id":"task-1","status":"queued","terminal":false,"results":[]}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	c, recorder := newImageStudioTestContext(t, http.MethodPost, "/api/studio/image-tasks/generations",
		strings.NewReader(`{"prompt":"a cat in space","model":"gpt-image-2","n":2,"size":"1024x1024","quality":"high","client_task_id":"forged"}`), 7)
	c.Request.Header.Set("Content-Type", "application/json")
	CreateImageStudioGenerationTask(c)

	payload := decodeImageStudioResponse(t, recorder)
	require.Equal(t, true, payload["success"])
	data, ok := payload["data"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "task-1", data["id"])

	assert.Equal(t, "/api/image-tasks/generations", gotPath)
	assert.Equal(t, "Bearer studio-secret", gotAuth)
	assert.Equal(t, "application/json", gotContentType)
	assert.Equal(t, "a cat in space", gotBody["prompt"])
	assert.Equal(t, float64(2), gotBody["n"])
	assert.Equal(t, "1024x1024", gotBody["size"])
	assert.Equal(t, "high", gotBody["quality"])
	taskID, ok := gotBody["client_task_id"].(string)
	require.True(t, ok)
	assert.NotEqual(t, "forged", taskID)
	assert.True(t, imageStudioTaskOwnedBy(taskID, 7))
}

func TestCreateImageStudioGenerationTaskSurfacesUpstreamError(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"detail":{"error":"model is not available"}}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	c, recorder := newImageStudioTestContext(t, http.MethodPost, "/api/studio/image-tasks/generations",
		strings.NewReader(`{"prompt":"a cat"}`), 7)
	c.Request.Header.Set("Content-Type", "application/json")
	CreateImageStudioGenerationTask(c)

	payload := decodeImageStudioResponse(t, recorder)
	assert.Equal(t, false, payload["success"])
	assert.Equal(t, "model is not available", payload["message"])
}

func TestListImageStudioTasksDropsOtherUsersTaskIDs(t *testing.T) {
	var gotIDs string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotIDs = r.URL.Query().Get("ids")
		_, _ = io.WriteString(w, `{"items":[],"missing_ids":[]}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	ownID := newImageStudioTaskID(7)
	foreignID := newImageStudioTaskID(8)
	c, recorder := newImageStudioTestContext(t, http.MethodGet,
		"/api/studio/image-tasks?ids="+ownID+","+foreignID+",not-a-task", nil, 7)
	ListImageStudioTasks(c)

	payload := decodeImageStudioResponse(t, recorder)
	require.Equal(t, true, payload["success"])
	assert.Equal(t, ownID, gotIDs)

	c, recorder = newImageStudioTestContext(t, http.MethodGet,
		"/api/studio/image-tasks?ids="+foreignID, nil, 7)
	ListImageStudioTasks(c)
	payload = decodeImageStudioResponse(t, recorder)
	require.Equal(t, true, payload["success"])
	data, ok := payload["data"].(map[string]any)
	require.True(t, ok)
	items, ok := data["items"].([]any)
	require.True(t, ok)
	assert.Empty(t, items)
}

func TestResumeImageStudioTaskPollRejectsForeignTask(t *testing.T) {
	called := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		_, _ = io.WriteString(w, `{}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	foreignID := newImageStudioTaskID(9)
	c, recorder := newImageStudioTestContext(t, http.MethodPost, "/api/studio/image-tasks/"+foreignID+"/resume-poll", strings.NewReader(`{}`), 7)
	c.Params = gin.Params{{Key: "task_id", Value: foreignID}}
	ResumeImageStudioTaskPoll(c)

	payload := decodeImageStudioResponse(t, recorder)
	assert.Equal(t, false, payload["success"])
	assert.Equal(t, "Image task not found or expired", payload["message"])
	assert.False(t, called)
}

func TestCreateImageStudioEditTaskMultipartForwardsUpload(t *testing.T) {
	var gotFields map[string]string
	var gotFileName, gotFileContent string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/api/image-tasks/edits", r.URL.Path)
		require.Equal(t, "Bearer studio-secret", r.Header.Get("Authorization"))
		require.NoError(t, r.ParseMultipartForm(1<<20))
		gotFields = map[string]string{
			"client_task_id": r.FormValue("client_task_id"),
			"prompt":         r.FormValue("prompt"),
			"model":          r.FormValue("model"),
			"n":              r.FormValue("n"),
			"size":           r.FormValue("size"),
			"quality":        r.FormValue("quality"),
		}
		file, header, err := r.FormFile("image")
		require.NoError(t, err)
		defer file.Close()
		gotFileName = header.Filename
		content, err := io.ReadAll(file)
		require.NoError(t, err)
		gotFileContent = string(content)
		_, _ = io.WriteString(w, `{"id":"edit-1","status":"queued","terminal":false,"results":[]}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("prompt", "make the sky purple"))
	require.NoError(t, writer.WriteField("model", "gpt-image-2.5"))
	require.NoError(t, writer.WriteField("n", "2"))
	require.NoError(t, writer.WriteField("size", "1024x1536"))
	require.NoError(t, writer.WriteField("quality", "medium"))
	require.NoError(t, writer.WriteField("client_task_id", "forged"))
	part, err := writer.CreateFormFile("image", "cat.png")
	require.NoError(t, err)
	_, err = part.Write([]byte("fake-png-bytes"))
	require.NoError(t, err)
	require.NoError(t, writer.Close())

	c, recorder := newImageStudioTestContext(t, http.MethodPost, "/api/studio/image-tasks/edits", &body, 7)
	c.Request.Header.Set("Content-Type", writer.FormDataContentType())
	CreateImageStudioEditTask(c)

	payload := decodeImageStudioResponse(t, recorder)
	require.Equal(t, true, payload["success"])
	assert.Equal(t, "make the sky purple", gotFields["prompt"])
	assert.Equal(t, "gpt-image-2.5", gotFields["model"])
	assert.Equal(t, "2", gotFields["n"])
	assert.Equal(t, "1024x1536", gotFields["size"])
	assert.Equal(t, "medium", gotFields["quality"])
	assert.NotEqual(t, "forged", gotFields["client_task_id"])
	assert.True(t, imageStudioTaskOwnedBy(gotFields["client_task_id"], 7))
	assert.Equal(t, "cat.png", gotFileName)
	assert.Equal(t, "fake-png-bytes", gotFileContent)
}

func TestGetImageStudioModelsFiltersImageModels(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/v1/models", r.URL.Path)
		require.Equal(t, "Bearer studio-secret", r.Header.Get("Authorization"))
		_, _ = io.WriteString(w, `{"object":"list","data":[{"id":"gpt-5.6"},{"id":"gpt-image-2"},{"id":"gpt-image-2.6"},{"id":"auto"}]}`)
	}))
	defer upstream.Close()
	t.Setenv(imageStudioBaseURLEnv, upstream.URL)
	t.Setenv(imageStudioAuthKeyEnv, "studio-secret")

	c, recorder := newImageStudioTestContext(t, http.MethodGet, "/api/studio/models", nil, 7)
	GetImageStudioModels(c)

	payload := decodeImageStudioResponse(t, recorder)
	require.Equal(t, true, payload["success"])
	data, ok := payload["data"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, []any{"gpt-image-2", "gpt-image-2.6"}, data["models"])
	assert.Equal(t, float64(imageStudioMaxImages), data["max_n"])
}

func TestImageStudioHandlersReportMissingConfiguration(t *testing.T) {
	t.Setenv(imageStudioBaseURLEnv, "")
	t.Setenv(imageStudioAuthKeyEnv, "")

	c, recorder := newImageStudioTestContext(t, http.MethodPost, "/api/studio/image-tasks/generations",
		strings.NewReader(`{"prompt":"a cat"}`), 7)
	c.Request.Header.Set("Content-Type", "application/json")
	CreateImageStudioGenerationTask(c)

	payload := decodeImageStudioResponse(t, recorder)
	assert.Equal(t, false, payload["success"])
	assert.Equal(t, "Image studio is not configured", payload["message"])
}
