using CHTManagement.Data;
using CHTManagement.DTO;
using CHTManagement.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
namespace CHTManagement.Controllers;
[Authorize(Roles = "CHT-CIO")]
[ApiController]
[Route("api/[controller]")]
public class ClerkController(ApplicationDbContext context) : ControllerBase
{
    private const int MaxBytes = 1024 * 1024;
    [HttpGet]
    public async Task<IActionResult> GetAll() => Ok(await context.Clerks.AsNoTracking()
        .OrderBy(x => x.ClerkName).Select(x => new { x.ClerkId, x.ClerkCode, x.ClerkName, x.Email, x.ContactNumber, x.IsActive }).ToListAsync());

    [HttpGet("{id:int}/signature")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> GetSignature(int id)
    {
        var clerk = await context.Clerks.AsNoTracking().Where(x => x.ClerkId == id)
            .Select(x => new { x.SignatureData, x.SignatureContentType }).FirstOrDefaultAsync();
        if (clerk == null) return NotFound();
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(clerk.SignatureData, clerk.SignatureContentType);
    }
    [HttpPost]
    [RequestSizeLimit(2 * MaxBytes)]
    public Task<IActionResult> Create([FromForm] SaveClerkRequest request) => Save(null, request);
    [HttpPut("{id:int}")]
    [RequestSizeLimit(2 * MaxBytes)]
    public Task<IActionResult> Update(int id, [FromForm] SaveClerkRequest request) => Save(id, request);

    private async Task<IActionResult> Save(int? id, SaveClerkRequest request)
    {
        var code = request.ClerkCode.Trim().ToUpperInvariant();
        var name = request.ClerkName.Trim();
        var email = request.Email.Trim().ToLowerInvariant();
        if (code.Length == 0 || name.Length == 0) return BadRequest(new { message = "Clerk ID and name are required." });
        var clerk = id.HasValue ? await context.Clerks.FindAsync(id.Value) : new Clerk();
        if (clerk == null) return NotFound(new { message = "Clerk not found." });
        if (await context.Clerks.AnyAsync(x => x.ClerkId != (id ?? 0) && (x.ClerkCode == code || x.Email == email)))
            return Conflict(new { message = "Clerk ID or email already exists." });
        if (request.Signature == null && !id.HasValue) return BadRequest(new { message = "Signature is required." });
        if (request.Signature is { } file)
        {
            if (file.Length < 12 || file.Length > MaxBytes) return BadRequest(new { message = "Signature must be a PNG or JPEG up to 1 MB." });
            using var stream = new MemoryStream();
            await file.CopyToAsync(stream);
            var bytes = stream.ToArray();
            bool png = bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
            bool jpeg = bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 && bytes[^2] == 255 && bytes[^1] == 217;
            if (!png && !jpeg) return BadRequest(new { message = "Only PNG and JPEG signature images are accepted." });
            clerk.SignatureData = bytes;
            clerk.SignatureContentType = png ? "image/png" : "image/jpeg";
        }
        clerk.ClerkCode = code; clerk.ClerkName = name; clerk.Email = email;
        clerk.ContactNumber = request.ContactNumber; clerk.IsActive = request.IsActive;
        if (!id.HasValue) context.Clerks.Add(clerk);
        try { await context.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException sql && (sql.Number == 2601 || sql.Number == 2627))
        { return Conflict(new { message = "Clerk ID or email already exists." }); }
        return Ok(new { clerk.ClerkId });
    }
}
