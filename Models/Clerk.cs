using System.ComponentModel.DataAnnotations;
namespace CHTManagement.Models;
public class Clerk
{
    public int ClerkId { get; set; }
    [MaxLength(50)] public string ClerkCode { get; set; } = "";
    [MaxLength(150)] public string ClerkName { get; set; } = "";
    [MaxLength(254)] public string Email { get; set; } = "";
    [MaxLength(16)] public string ContactNumber { get; set; } = "";
    public byte[] SignatureData { get; set; } = Array.Empty<byte>();
    [MaxLength(20)] public string SignatureContentType { get; set; } = "";
    public bool IsActive { get; set; } = true;
}
