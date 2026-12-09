using System.Diagnostics;
using System.Text.Json;
using PhoenixWin.Host;

namespace PhoenixWin.Api;

public sealed class TaskResult
{
    public string Output { get; set; } = string.Empty;
    public string Error { get; set; } = string.Empty;
    public int Status { get; set; } = -1;
}

/// <summary>
/// Process execution service backing Phoenix Task.run(path, args, callback).
/// Runs processes windowless and delivers completion callbacks on the UI thread.
/// </summary>
public sealed class TaskService
{
    private readonly UiDispatcher _dispatcher;

    public TaskService(UiDispatcher dispatcher)
    {
        _dispatcher = dispatcher;
    }

    public TaskResult Run(string path, string argsJson, dynamic? callback)
    {
        var result = new TaskResult();
        string[] argList = [];
        if (!string.IsNullOrWhiteSpace(argsJson))
        {
            try { argList = JsonSerializer.Deserialize<string[]>(argsJson) ?? []; }
            catch { argList = []; }
        }

        _ = Task.Run(async () =>
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = path,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                foreach (var a in argList) psi.ArgumentList.Add(a);

                using var proc = Process.Start(psi);
                if (proc is null)
                {
                    result.Status = -1;
                    result.Error = $"Failed to start {path}";
                }
                else
                {
                    var stdoutTask = proc.StandardOutput.ReadToEndAsync();
                    var stderrTask = proc.StandardError.ReadToEndAsync();
                    await proc.WaitForExitAsync();
                    result.Output = await stdoutTask;
                    result.Error = await stderrTask;
                    result.Status = proc.ExitCode;
                }
            }
            catch (Exception ex)
            {
                result.Status = -1;
                result.Error = ex.Message;
            }

            if (callback is not null)
            {
                _dispatcher.Post(() =>
                {
                    try { callback(result); }
                    catch { }
                });
            }
        });

        return result;
    }
}
