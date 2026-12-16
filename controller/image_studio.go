package controller

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	imageStudioBaseURLEnv = "CHATGPT2API_BASE_URL"
	imageStudioAuthKeyEnv = "CHATGPT2API_AUTH_KEY"

	imageStudioDefaultModel   = "gpt-image-2"
	imageStudioDefaultQuality = "auto"
	imageStudioDefaultSize    = "auto"

	imageStudioMaxPromptRunes  = 8000
	imageStudioMaxImages       = 4
	imageStudioMaxTaskIDs      = 50
	imageStudioMaxEditBytes    = 64 << 20
	imageStudioMaxUpstreamBody = 8 << 20
	imageStudioMaxMultipartMem = 32 << 20
)

var (
	imageStudioHTTPClient = &http.Client{Timeout: 60 * time.Second}
	// resume-poll long-polls on the upstream side for up to extra_timeout_secs.
	imageStudioResumeHTTPClient = &http.Client{Timeout: 150 * time.Second}

	imageStudioSizes = []string{
		"1024x1024",
		"1024x1536",
		"1536x1024",
		"1024x1365",
		"1365x1024",
		"1088x1920",
		"1920x1088",
	}
	imageStudioQualities = []string{"auto", "low", "medium", "high"}
)

type imageStudioGenerationRequest struct {
	Prompt  string `json:"prompt"`
	Model   string `json:"model"`
	N       int    `json:"n"`
	Size    string `json:"size"`
	Quality string `json:"quality"`
}

type imageStudioEditRequest struct {
	Prompt   string   `json:"prompt"`
	Model    string   `json:"model"`
	N        int      `json:"n"`
	Size     string   `json:"size"`
	Quality  string   `json:"quality"`
	ImageURL string   `json:"image_url"`
	Images   []string `json:"images"`
}

type imageStudioResumePollRequest struct {
	ExtraTimeoutSecs float64 `json:"extra_timeout_secs"`
}

func imageStudioUpstreamConfig() (string, string, bool) {
	baseURL := strings.TrimRight(strings.TrimSpace(os.Getenv(imageStudioBaseURLEnv)), "/")
	authKey := strings.TrimSpace(os.Getenv(imageStudioAuthKeyEnv))
	if baseURL == "" || authKey == "" {
		return "", "", false
	}
	return baseURL, authKey, true
}

func imageStudioTaskPrefix(userID int) string {
	return fmt.Sprintf("u%d-", userID)
}

func newImageStudioTaskID(userID int) string {
	return imageStudioTaskPrefix(userID) + uuid.NewString()
}

func imageStudioTaskOwnedBy(taskID string, userID int) bool {
	prefix := imageStudioTaskPrefix(userID)
	return strings.HasPrefix(taskID, prefix) && len(taskID) > len(prefix)
}

func newImageStudioUpstreamRequest(ctx context.Context, method, path string, body io.Reader, contentType string) (*http.Request, error) {
	baseURL, authKey, ok := imageStudioUpstreamConfig()
	if !ok {
		return nil, errors.New("Image studio is not configured")
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	req, err := http.NewRequestWithContext(ctx, method, baseURL+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+authKey)
	req.Header.Set("Accept", "application/json")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	return req, nil
}

func doImageStudioUpstreamRequest(client *http.Client, req *http.Request) ([]byte, int, error) {
	resp, err := client.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, imageStudioMaxUpstreamBody))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	return body, resp.StatusCode, nil
}

// imageStudioUpstreamErrorMessage extracts the human readable message from a
// chatgpt2api/FastAPI error body. The upstream emits several shapes:
// {"detail":"..."}, {"detail":{"error":"..."}}, {"detail":[{"msg":"..."}]}
// and OpenAI style {"error":{"message":"..."}}.
func imageStudioUpstreamErrorMessage(body []byte) string {
	var payload map[string]any
	if err := common.Unmarshal(body, &payload); err != nil {
		return ""
	}
	if detail, ok := payload["detail"]; ok {
		if msg := imageStudioMessageFromValue(detail); msg != "" {
			return msg
		}
	}
	if msg := imageStudioMessageFromValue(payload["error"]); msg != "" {
		return msg
	}
	return imageStudioMessageFromValue(payload["message"])
}

func imageStudioMessageFromValue(value any) string {
	switch typed := value.(type) {
	case string:
		return strings.TrimSpace(typed)
	case map[string]any:
		for _, key := range []string{"error", "message", "msg", "detail"} {
			if msg := imageStudioMessageFromValue(typed[key]); msg != "" {
				return msg
			}
		}
	case []any:
		for _, item := range typed {
			if msg := imageStudioMessageFromValue(item); msg != "" {
				return msg
			}
		}
	}
	return ""
}

func writeImageStudioRawSuccess(c *gin.Context, body []byte) {
	var raw common.RawMessage
	if err := common.Unmarshal(body, &raw); err != nil {
		common.ApiErrorT(c, "Image generation service is unavailable")
		return
	}
	common.ApiSuccess(c, raw)
}

func writeImageStudioUpstreamFailure(c *gin.Context, status int, body []byte) {
	if msg := imageStudioUpstreamErrorMessage(body); msg != "" {
		common.ApiErrorMsg(c, msg)
		return
	}
	if status == http.StatusServiceUnavailable || status == http.StatusBadGateway || status == http.StatusGatewayTimeout {
		common.ApiErrorT(c, "Image generation service is unavailable")
		return
	}
	common.ApiErrorT(c, "Image generation request failed (HTTP {{status}})", map[string]any{"status": status})
}

func writeImageStudioRequestError(c *gin.Context, err error) {
	if err != nil && err.Error() == "Image studio is not configured" {
		common.ApiErrorT(c, "Image studio is not configured")
		return
	}
	common.ApiErrorT(c, "Image generation service is unavailable")
}

// buildImageStudioPayload validates the shared generation/edit fields and
// returns the JSON payload sent upstream. All tasks are created under the
// server-side upstream identity, so the task id is scoped to the caller.
func buildImageStudioPayload(userID int, prompt, model string, n int, size, quality string) (map[string]any, error) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return nil, errors.New("Prompt is required")
	}
	if len([]rune(prompt)) > imageStudioMaxPromptRunes {
		return nil, errors.New("Prompt is too long")
	}

	model = strings.TrimSpace(model)
	if model == "" {
		model = imageStudioDefaultModel
	}
	if !strings.HasPrefix(model, "gpt-image") {
		return nil, errors.New("Unsupported image model")
	}

	if n == 0 {
		n = 1
	}
	if n < 1 || n > imageStudioMaxImages {
		return nil, errors.New("Image count must be between 1 and 4")
	}

	quality = strings.TrimSpace(quality)
	if quality == "" {
		quality = imageStudioDefaultQuality
	}
	if !containsString(imageStudioQualities, quality) {
		return nil, errors.New("Unsupported image quality")
	}

	size = strings.TrimSpace(size)
	if size == "" {
		size = imageStudioDefaultSize
	}
	if size != imageStudioDefaultSize && !containsString(imageStudioSizes, size) {
		return nil, errors.New("Unsupported image size")
	}

	payload := map[string]any{
		"client_task_id": newImageStudioTaskID(userID),
		"prompt":         prompt,
		"model":          model,
		"n":              n,
		"quality":        quality,
	}
	if size != imageStudioDefaultSize {
		payload["size"] = size
	}
	return payload, nil
}

func containsString(items []string, target string) bool {
	for _, item := range items {
		if item == target {
			return true
		}
	}
	return false
}

func GetImageStudioModels(c *gin.Context) {
	req, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodGet, "/v1/models", nil, "")
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioHTTPClient, req)
	if err != nil || status < http.StatusOK || status >= http.StatusMultipleChoices {
		common.ApiErrorT(c, "Failed to load image models")
		return
	}
	var payload struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := common.Unmarshal(body, &payload); err != nil {
		common.ApiErrorT(c, "Failed to load image models")
		return
	}
	models := make([]string, 0, len(payload.Data))
	for _, item := range payload.Data {
		id := strings.TrimSpace(item.ID)
		if strings.HasPrefix(id, "gpt-image") {
			models = append(models, id)
		}
	}
	if len(models) == 0 {
		models = append(models, imageStudioDefaultModel)
	}
	common.ApiSuccess(c, gin.H{
		"models":    models,
		"sizes":     imageStudioSizes,
		"qualities": imageStudioQualities,
		"max_n":     imageStudioMaxImages,
	})
}

func CreateImageStudioGenerationTask(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imageStudioMaxEditBytes)
	var req imageStudioGenerationRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	payload, err := buildImageStudioPayload(c.GetInt("id"), req.Prompt, req.Model, req.N, req.Size, req.Quality)
	if err != nil {
		common.ApiErrorT(c, err.Error())
		return
	}
	requestBody, err := common.Marshal(payload)
	if err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	upstreamReq, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodPost, "/api/image-tasks/generations", bytes.NewReader(requestBody), "application/json")
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioHTTPClient, upstreamReq)
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	if status < http.StatusOK || status >= http.StatusMultipleChoices {
		writeImageStudioUpstreamFailure(c, status, body)
		return
	}
	writeImageStudioRawSuccess(c, body)
}

func CreateImageStudioEditTask(c *gin.Context) {
	if c.ContentType() == "application/json" {
		createImageStudioEditTaskJSON(c)
		return
	}
	createImageStudioEditTaskMultipart(c)
}

func createImageStudioEditTaskJSON(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imageStudioMaxEditBytes)
	var req imageStudioEditRequest
	if err := common.DecodeJson(c.Request.Body, &req); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	payload, err := buildImageStudioPayload(c.GetInt("id"), req.Prompt, req.Model, req.N, req.Size, req.Quality)
	if err != nil {
		common.ApiErrorT(c, err.Error())
		return
	}
	references := make([]string, 0, len(req.Images)+1)
	if ref := strings.TrimSpace(req.ImageURL); ref != "" {
		references = append(references, ref)
	}
	for _, ref := range req.Images {
		if trimmed := strings.TrimSpace(ref); trimmed != "" {
			references = append(references, trimmed)
		}
	}
	if len(references) == 0 {
		common.ApiErrorT(c, "Reference image is required")
		return
	}
	for _, ref := range references {
		if !isAllowedImageStudioReference(ref) {
			common.ApiErrorT(c, "Unsupported reference image")
			return
		}
	}
	if len(references) == 1 {
		payload["image_url"] = references[0]
	} else {
		payload["images"] = references
	}
	requestBody, err := common.Marshal(payload)
	if err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	upstreamReq, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodPost, "/api/image-tasks/edits", bytes.NewReader(requestBody), "application/json")
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioHTTPClient, upstreamReq)
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	if status < http.StatusOK || status >= http.StatusMultipleChoices {
		writeImageStudioUpstreamFailure(c, status, body)
		return
	}
	writeImageStudioRawSuccess(c, body)
}

func isAllowedImageStudioReference(ref string) bool {
	lower := strings.ToLower(ref)
	return strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "data:image/")
}

func createImageStudioEditTaskMultipart(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imageStudioMaxEditBytes)
	if err := c.Request.ParseMultipartForm(imageStudioMaxMultipartMem); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	if c.Request.MultipartForm != nil {
		defer c.Request.MultipartForm.RemoveAll()
	}
	n := 1
	if rawN := strings.TrimSpace(c.PostForm("n")); rawN != "" {
		parsed, err := strconv.Atoi(rawN)
		if err != nil {
			common.ApiErrorT(c, "Image count must be between 1 and 4")
			return
		}
		n = parsed
	}
	payload, err := buildImageStudioPayload(c.GetInt("id"), c.PostForm("prompt"), c.PostForm("model"), n, c.PostForm("size"), c.PostForm("quality"))
	if err != nil {
		common.ApiErrorT(c, err.Error())
		return
	}

	var imageFiles []*multipart.FileHeader
	imageURL := strings.TrimSpace(c.PostForm("image_url"))
	if c.Request.MultipartForm != nil {
		imageFiles = append(imageFiles, c.Request.MultipartForm.File["image"]...)
		imageFiles = append(imageFiles, c.Request.MultipartForm.File["image[]"]...)
	}
	if len(imageFiles) == 0 && imageURL == "" {
		common.ApiErrorT(c, "Reference image is required")
		return
	}
	if imageURL != "" && !isAllowedImageStudioReference(imageURL) {
		common.ApiErrorT(c, "Unsupported reference image")
		return
	}

	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	for _, key := range []string{"client_task_id", "prompt", "model", "quality"} {
		if err := writer.WriteField(key, fmt.Sprint(payload[key])); err != nil {
			common.ApiErrorT(c, "Invalid request body")
			return
		}
	}
	if err := writer.WriteField("n", fmt.Sprint(payload["n"])); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	if size, ok := payload["size"]; ok {
		if err := writer.WriteField("size", fmt.Sprint(size)); err != nil {
			common.ApiErrorT(c, "Invalid request body")
			return
		}
	}
	if imageURL != "" {
		if err := writer.WriteField("image_url", imageURL); err != nil {
			common.ApiErrorT(c, "Invalid request body")
			return
		}
	}
	for _, header := range imageFiles {
		if err := copyImageStudioUpload(writer, header); err != nil {
			common.ApiErrorT(c, "Invalid request body")
			return
		}
	}
	if err := writer.Close(); err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}

	upstreamReq, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodPost, "/api/image-tasks/edits", bytes.NewReader(buf.Bytes()), writer.FormDataContentType())
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioHTTPClient, upstreamReq)
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	if status < http.StatusOK || status >= http.StatusMultipleChoices {
		writeImageStudioUpstreamFailure(c, status, body)
		return
	}
	writeImageStudioRawSuccess(c, body)
}

func copyImageStudioUpload(writer *multipart.Writer, header *multipart.FileHeader) error {
	file, err := header.Open()
	if err != nil {
		return err
	}
	defer file.Close()
	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	partHeader := make(textproto.MIMEHeader, 2)
	partHeader.Set("Content-Disposition", mime.FormatMediaType("form-data", map[string]string{
		"name":     "image",
		"filename": header.Filename,
	}))
	partHeader.Set("Content-Type", contentType)
	part, err := writer.CreatePart(partHeader)
	if err != nil {
		return err
	}
	_, err = io.Copy(part, file)
	return err
}

func ListImageStudioTasks(c *gin.Context) {
	userID := c.GetInt("id")
	rawIDs := strings.TrimSpace(c.Query("ids"))
	ids := make([]string, 0, 8)
	seen := make(map[string]struct{}, 8)
	if rawIDs != "" {
		for part := range strings.SplitSeq(rawIDs, ",") {
			id := strings.TrimSpace(part)
			if id == "" || !imageStudioTaskOwnedBy(id, userID) {
				continue
			}
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			ids = append(ids, id)
			if len(ids) >= imageStudioMaxTaskIDs {
				break
			}
		}
	}
	if len(ids) == 0 {
		common.ApiSuccess(c, gin.H{"items": []any{}, "missing_ids": []any{}})
		return
	}
	req, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodGet, "/api/image-tasks?ids="+url.QueryEscape(strings.Join(ids, ",")), nil, "")
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioHTTPClient, req)
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	if status < http.StatusOK || status >= http.StatusMultipleChoices {
		writeImageStudioUpstreamFailure(c, status, body)
		return
	}
	writeImageStudioRawSuccess(c, body)
}

func ResumeImageStudioTaskPoll(c *gin.Context) {
	taskID := strings.TrimSpace(c.Param("task_id"))
	if !imageStudioTaskOwnedBy(taskID, c.GetInt("id")) {
		common.ApiErrorT(c, "Image task not found or expired")
		return
	}
	var req imageStudioResumePollRequest
	if c.Request.Body != nil {
		_ = common.DecodeJson(c.Request.Body, &req)
	}
	if req.ExtraTimeoutSecs < 5 || req.ExtraTimeoutSecs > 120 {
		req.ExtraTimeoutSecs = 30
	}
	requestBody, err := common.Marshal(req)
	if err != nil {
		common.ApiErrorT(c, "Invalid request body")
		return
	}
	upstreamReq, err := newImageStudioUpstreamRequest(c.Request.Context(), http.MethodPost, "/api/image-tasks/"+url.PathEscape(taskID)+"/resume-poll", bytes.NewReader(requestBody), "application/json")
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	body, status, err := doImageStudioUpstreamRequest(imageStudioResumeHTTPClient, upstreamReq)
	if err != nil {
		writeImageStudioRequestError(c, err)
		return
	}
	if status < http.StatusOK || status >= http.StatusMultipleChoices {
		writeImageStudioUpstreamFailure(c, status, body)
		return
	}
	writeImageStudioRawSuccess(c, body)
}
