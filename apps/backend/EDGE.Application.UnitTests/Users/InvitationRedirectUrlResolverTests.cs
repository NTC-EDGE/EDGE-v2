using System.Threading.Tasks;
using FluentAssertions;
using Xunit;
using EDGE.Application.Users.Commands.AdminCreateUser;

namespace EDGE.Application.UnitTests.Users;

public class InvitationRedirectUrlResolverTests
{
    [Fact]
    public void ResolveRedirectUrl_ShouldUseExplicitValidRedirectUrl_WhenProvided()
    {
        var result = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            explicitRedirectUrl: "https://internal.ntc-edge.gov.ph/internal/login",
            requestOrigin: "https://admin.ntc-edge.gov.ph",
            configuredInternalPortalUrl: "http://localhost:8082",
            isSuperAdmin: false);

        result.Should().Be("https://internal.ntc-edge.gov.ph/internal/login");
    }

    [Fact]
    public void ResolveRedirectUrl_ShouldIgnoreSeededLocalhostConfig_WhenRequestComesFromDeployedHost()
    {
        var result = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            explicitRedirectUrl: null,
            requestOrigin: "https://admin.ntc-edge.gov.ph",
            configuredInternalPortalUrl: "http://localhost:8082",
            isSuperAdmin: false);

        result.Should().Be("https://admin.ntc-edge.gov.ph");
        result.Should().NotContain("localhost");
    }

    [Fact]
    public void ResolveRedirectUrl_ShouldUseConfiguredNonLocalhostInternalPortal_ForRegionalStaff()
    {
        var result = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            explicitRedirectUrl: null,
            requestOrigin: "https://admin.ntc-edge.gov.ph",
            configuredInternalPortalUrl: "https://internal.ntc-edge.gov.ph",
            isSuperAdmin: false);

        result.Should().Be("https://internal.ntc-edge.gov.ph/internal/login");
    }

    [Fact]
    public void ResolveRedirectUrl_ShouldUseRequestOriginSignIn_ForSuperAdmin()
    {
        var result = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            explicitRedirectUrl: null,
            requestOrigin: "https://admin.ntc-edge.gov.ph",
            configuredInternalPortalUrl: "https://internal.ntc-edge.gov.ph",
            isSuperAdmin: true);

        result.Should().Be("https://admin.ntc-edge.gov.ph/sign-in");
    }

    [Fact]
    public void ResolveRedirectUrl_ShouldNeverReturnHardcodedLocalhost8081_WhenNoInputsExist()
    {
        var result = InvitationRedirectUrlResolver.ResolveRedirectUrl(
            explicitRedirectUrl: null,
            requestOrigin: null,
            configuredInternalPortalUrl: null,
            isSuperAdmin: false);

        result.Should().BeNull();
    }

    [Fact]
    public async Task Validator_ShouldRejectMalformedOrNonHttpRedirectUrl_AndAcceptHttps()
    {
        var validator = new AdminCreateUserCommandValidator();

        var badCommand = new AdminCreateUserCommand(
            Email: "officer@ntc.gov.ph",
            FirstName: "Juan",
            LastName: "Dela Cruz",
            RedirectUrl: "javascript:alert(1)");
        (await validator.ValidateAsync(badCommand)).IsValid.Should().BeFalse();

        var relativeCommand = new AdminCreateUserCommand(
            Email: "officer@ntc.gov.ph",
            FirstName: "Juan",
            LastName: "Dela Cruz",
            RedirectUrl: "/internal/login");
        (await validator.ValidateAsync(relativeCommand)).IsValid.Should().BeFalse();

        var validCommand = new AdminCreateUserCommand(
            Email: "officer@ntc.gov.ph",
            FirstName: "Juan",
            LastName: "Dela Cruz",
            RedirectUrl: "https://internal.ntc-edge.gov.ph/internal/login");
        (await validator.ValidateAsync(validCommand)).IsValid.Should().BeTrue();
    }
}
